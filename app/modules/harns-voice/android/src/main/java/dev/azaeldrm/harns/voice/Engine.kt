package dev.azaeldrm.harns.voice

import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicLong

/** What a transcription gave: the text, how long it took (wait after stop), how long it first waited for the model to
 * load, whether an NPU model fell back instead ([Session.fellBack]), where it ran ("CPU", "GPU" or "NPU"), and which
 * model rescued it when a decoder-only NPU model fell back ([Session.fallbackModel]). */
internal class Heard(val text: String, val ms: Long, val waitMs: Long, val fellBack: Boolean, val processor: String, val fallbackModel: String? = null)

/**
 * The chosen model, loaded once (the first dictation loads it while the person speaks) and kept loaded until another is
 * asked for or harns ends, and the transcriptions, one at a time on one thread, off the main thread. [cancel] stops the
 * one in progress.
 */
internal object Engine {
  private val worker = Executors.newSingleThreadExecutor { Thread(it, "harns speech") }
  private val jobs = AtomicLong()
  @Volatile private var current = 0L
  /** Where the GPU library keeps compiled kernels (set by the module from the app's cache folder). */
  @Volatile var kernelCache: File? = null
  /** An NPU model's encoder folder (checked), native-library folder, and optional compile cache folder. */
  @Volatile var npuFiles: (ModelPin) -> NpuFiles? = { null }
  /** Installed fallback model when a decoder-only NPU model fails (ModelPin.fallbackOrder). */
  @Volatile var fallbackModel: (ModelPin) -> Pair<ModelPin, File>? = { null }
  val loadMs get() = session.loadMs
  val loadedPin get() = session.loaded

  private val threads by lazy {
    val cores = Runtime.getRuntime().availableProcessors()
    threadsFor((0 until cores).map { runCatching { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLong() }.getOrDefault(0L) }, cores)
  }

  /** The GPU library, configured as it loads (openclSettings). Null when it can't load (no libOpenCL.so on this
   * phone, or an x86_64 build). */
  private fun gpu(): SpeechLib? = runCatching { SpeechOpencl.also { it.lastStatus() } }
    .getOrElse { Log.i("harns-voice", "no GPU engine: ${it.javaClass.simpleName}"); null }

  /** Whether this phone can load the GPU engine: an Adreno/Intel GPU, or an NPU-capable Snapdragon (Whisper on the NPU
   * loads through the GPU library's `loadNpu`; excluding it would fall back to the CPU). A Mali GPU is rejected by ggml,
   * so its phones load the CPU engine directly instead of probing the GPU for nothing. */
  private val npuSupported = ModelPin.npuSupported(Build.SUPPORTED_ABIS.toList(), Build.SOC_MODEL, Build.BOARD)
  private val gpuEngineUsable = ModelPin.gpuEngineUsable(Build.SOC_MANUFACTURER, npuSupported)

  /** Whisper goes on the GPU when it loads there (11 s of speech in ~2.8 s on the S24 Ultra against ~16 s on the CPU). */
  private val session = Session(
    { pin -> listOfNotNull(if (pin.gpu && gpuEngineUsable) gpu() else null, SpeechCpu) },
    { threads },
    { pin -> npuFiles(pin) },
    { pin -> fallbackModel(pin) },
  ) { Log.i("harns-voice", it) }

  /** Loads [pin]'s model now, if it isn't, so the next transcription doesn't wait for it; failures wait for that one. */
  fun prepare(pin: ModelPin, file: () -> File?): Future<*> = worker.submit { runCatching { session.ensure(pin, file) } }

  /** Compiles the Cohere 2B 30 s ONNX window into [cacheDir] on the worker thread, freeing any loaded
   * model first so `libQnnHtpPrepare.so` has maximum free RAM. */
  fun prepareCohere(encoderDir: String, cacheDir: String, libDir: String, listener: CoherePrepareListener?): Future<Boolean> =
    worker.submit(Callable {
      session.free()
      runCatching { SpeechNpu.prepareCohere(encoderDir, cacheDir, libDir, listener) }.getOrDefault(false)
    })

  /** One streaming (or single-shot) dictation bound to a single [job] ID so [cancel] aborts any active piece and
   * drops all queued pieces atomically. */
  internal class StreamHandle(
    private val pin: ModelPin,
    private val file: () -> File?,
    startHints: String?,
    val job: Long,
  ) {
    @Volatile private var prepareDoneAt = 0L
    private val runner = StreamRunner(
      session = session,
      pin = pin,
      file = file,
      startHints = startHints,
      job = job,
      current = { current },
      clockMs = { SystemClock.elapsedRealtime() },
      log = { Log.i("harns-voice", it) },
    )

    /** Activates this stream and starts loading [pin]'s model in the background while the person speaks. */
    fun begin() {
      current = job
      worker.submit {
        if (current != job) return@submit
        val wasLoaded = session.loaded == pin
        runCatching { session.ensure(pin, file) }
        if (!wasLoaded && session.loaded != null) Log.i("harns-voice", "session load: model=${pin.id} load_ms=${session.loadMs}")
        prepareDoneAt = SystemClock.elapsedRealtime()
      }
    }

    /** Queues one finished piece cut during recording onto the single speech worker thread. */
    fun submitPiece(piece: AudioPiece) {
      if (current != job) {
        Log.i("harns-voice", "piece ${piece.index} dropped: this dictation is no longer current (cancelled or replaced)")
        return
      }
      val queuedAt = SystemClock.elapsedRealtime()
      worker.submit { runner.processPiece(piece, queuedAtMs = queuedAt) }
    }

    /** A recording that gave no background piece (under 12 s, or no pause found before stop): <= 30 s runs in one
     * piece; > 30 s splits at pauses into <= 30 s pieces so Whisper never drops sentences. */
    fun finishSingle(pcm: FloatArray, audioMs: Long, finalHints: String?): Future<Heard?> {
      val asked = SystemClock.elapsedRealtime()
      return worker.submit(Callable {
        if (current != job) return@Callable null
        session.ensure(pin, file)
        val started = SystemClock.elapsedRealtime()
        val loadWait = if (prepareDoneAt in 1L..asked) 0L else maxOf(0L, started - asked)
        val pieces = StreamChunker.splitOffline(pcm, pin.strict)
        val summary = runner.transcribeBatch(pieces, audioMs, finalHints, { SystemClock.elapsedRealtime() - started }, loadWait) ?: return@Callable null
        Heard(summary.text, SystemClock.elapsedRealtime() - started, loadWait, summary.fellBack, session.processor, summary.fallbackModel)
      })
    }

    /** Streaming finish: waits for queued pieces, transcribes optional non-silent [tail], and returns wait-after-stop ms. */
    fun finish(tail: AudioPiece?, audioMs: Long, finalHints: String?): Future<Heard?> {
      val stopped = SystemClock.elapsedRealtime()
      return worker.submit(Callable {
        if (current != job) return@Callable null
        val loadWait = if (prepareDoneAt > stopped) prepareDoneAt - stopped else 0L
        val summary = runner.finish(tail, audioMs, finalHints, { SystemClock.elapsedRealtime() - stopped }, loadWait) ?: return@Callable null
        val waitAfterStop = SystemClock.elapsedRealtime() - stopped
        Heard(summary.text, maxOf(0L, waitAfterStop - loadWait), loadWait, summary.fellBack, session.processor, summary.fallbackModel)
      })
    }

    /** Discards queued pieces and aborts any piece currently decoding for this dictation. */
    fun cancel() {
      if (current == job) Engine.cancel()
    }
  }

  /** Allocates a [StreamHandle] for a new dictation; call [StreamHandle.begin] once the microphone has opened. */
  fun newStream(pin: ModelPin, file: () -> File?, hints: String?): StreamHandle =
    StreamHandle(pin, file, hints, jobs.incrementAndGet())

  /** What [pin]'s model heard in [pcm] (16 kHz mono), or null when [cancel] stopped it. [file] is called on the worker,
   * where it may hash the model the first time (ModelStore.verified). Long audio (> 30 s) is internally split at pauses
   * into <= 30 s pieces so Whisper never drops sentences. */
  fun transcribe(pin: ModelPin, file: () -> File?, pcm: FloatArray, hints: String?): Future<Heard?> {
    val job = jobs.incrementAndGet()
    current = job
    val asked = SystemClock.elapsedRealtime()
    return worker.submit(Callable {
      if (current != job) return@Callable null
      val wasLoaded = session.loaded == pin
      session.ensure(pin, file)
      val started = SystemClock.elapsedRealtime()
      if (!wasLoaded) Log.i("harns-voice", "session load: model=${pin.id} load_ms=${session.loadMs}")
      val loadWait = started - asked
      val audioMs = pcm.size * 1000L / RATE
      val runner = StreamRunner(session, pin, file, hints, job, { current }, { SystemClock.elapsedRealtime() }, { Log.i("harns-voice", it) }, pathLabel = "stop")
      val pieces = StreamChunker.splitOffline(pcm, pin.strict)
      val summary = runner.transcribeBatch(pieces, audioMs, hints, { SystemClock.elapsedRealtime() - started }, loadWait) ?: return@Callable null
      Heard(summary.text, SystemClock.elapsedRealtime() - started, loadWait, summary.fellBack, session.processor, summary.fallbackModel)
    })
  }

  /** Stops the transcription in progress (and any queued pieces), which then give null. */
  fun cancel() {
    val job = current
    current = 0
    session.abort(job)
  }

  /** Frees the model if it's one of [pins] (before a file it reads is deleted). */
  fun unload(vararg pins: ModelPin): Future<*> = worker.submit { if (session.loaded in pins) session.free() }
}
