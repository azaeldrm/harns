package dev.azaeldrm.harns.voice

import android.os.SystemClock
import android.util.Log
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicLong

/** What a transcription gave: the text, how long it took, how long it first waited for the model to load, and whether
 * Whisper on the NPU ran as plain Whisper instead ([Session.fellBack]). */
internal class Heard(val text: String, val ms: Long, val waitMs: Long, val fellBack: Boolean)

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
  /** Whisper on the NPU's encoder folder (checked) and the native-library folder, set by the module. */
  @Volatile var npuFiles: () -> NpuFiles? = { null }
  val loadMs get() = session.loadMs

  private val threads by lazy {
    val cores = Runtime.getRuntime().availableProcessors()
    threadsFor((0 until cores).map { runCatching { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLong() }.getOrDefault(0L) }, cores)
  }

  /** The GPU library, configured as it loads (openclSettings). Null when it can't load (no libOpenCL.so on this
   * phone, or an x86_64 build). */
  private fun gpu(): SpeechLib? = runCatching { SpeechOpencl.also { it.lastStatus() } }
    .getOrElse { Log.i("harns-voice", "no GPU engine: ${it.javaClass.simpleName}"); null }

  /** Whisper goes on the GPU when it loads there (11 s of speech in ~2.8 s on the S24 Ultra against ~16 s on the CPU). */
  private val session = Session({ pin -> listOfNotNull(if (pin.gpu) gpu() else null, SpeechCpu) }, { threads }, { npuFiles() }) { Log.i("harns-voice", it) }

  /** Loads [pin]'s model now, if it isn't, so the next transcription doesn't wait for it; failures wait for that one. */
  fun prepare(pin: ModelPin, file: () -> File?): Future<*> = worker.submit { runCatching { session.ensure(pin, file) } }

  /** What [pin]'s model heard in [pcm] (16 kHz mono), or null when [cancel] stopped it. [file] is called on the worker,
   * where it may hash the model the first time (ModelStore.verified). */
  fun transcribe(pin: ModelPin, file: () -> File?, pcm: FloatArray, hints: String?): Future<Heard?> {
    val job = jobs.incrementAndGet()
    current = job
    val asked = SystemClock.elapsedRealtime()
    return worker.submit(Callable {
      if (current != job) return@Callable null
      session.ensure(pin, file)
      val started = SystemClock.elapsedRealtime()
      session.transcribe(pin, file, pcm, hints, job) { current }?.let { Heard(it, SystemClock.elapsedRealtime() - started, started - asked, session.fellBack) }
    })
  }

  /** Stops the transcription in progress (and one queued), which then gives null. */
  fun cancel() {
    val job = current
    current = 0
    session.abort(job)
  }

  /** Frees the model if it's one of [pins] (before a file it reads is deleted). */
  fun unload(vararg pins: ModelPin): Future<*> = worker.submit { if (session.loaded in pins) session.free() }
}
