package dev.azaeldrm.harns.voice

import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicLong

/** An engine library's JNI functions (src/main/cpp/harnsvoice.cpp, bench.cpp): [Whisper] for dictation, and the voice
 * benchmark's variants (Bench.kt), each its own library answering for its own class. */
internal interface WhisperLib {
  /** A session, or 0 when it failed ([outOfMemory] says whether memory was why). */
  fun load(file: String, threads: Int): Long
  fun outOfMemory(): Boolean
  fun free(handle: Long)
  /** UTF-8 text, or null when it failed or [abort] stopped it. [hints] go in Whisper's prompt. */
  fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray?
  fun abort(job: Long)
  /** How the last transcription ended, by transcribe.cpp's name for it. */
  fun lastStatus(): String

  // BENCHMARK (bench.cpp): only the voice benchmark calls these.
  /** A session on the CPU, or on the library's GPU device when [gpu]; 0 when it failed ([benchReason] says why). */
  fun benchLoad(file: String, threads: Int, gpu: Boolean): Long
  fun benchReason(): String
  /** Where the model runs: backend · device. */
  fun benchDevice(handle: Long): String
  /** The last run's mel, encoder and decoder milliseconds. */
  fun benchTimings(handle: Long): FloatArray
  /** The scheduler's splits by backend since the last call ("Vulkan0 40, CPU 12"). */
  fun benchSplits(): String
}

/** transcribe.cpp's Whisper, through libharnsvoice.so (src/main/cpp/harnsvoice.cpp): what dictation uses. */
internal object Whisper : WhisperLib {
  init { System.loadLibrary("harnsvoice") }
  external override fun load(file: String, threads: Int): Long
  external override fun outOfMemory(): Boolean
  external override fun free(handle: Long)
  external override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray?
  external override fun abort(job: Long)
  external override fun lastStatus(): String
  external override fun benchLoad(file: String, threads: Int, gpu: Boolean): Long
  external override fun benchReason(): String
  external override fun benchDevice(handle: Long): String
  external override fun benchTimings(handle: Long): FloatArray
  external override fun benchSplits(): String
}

/** How many threads Whisper gets: the cores outside the slowest cluster (6 of the S24 Ultra's 8), from each core's top
 * frequency; half the cores when those can't be read. At least 2, at most 6. */
internal fun threadsFor(maxFreqs: List<Long>, cores: Int): Int {
  val known = maxFreqs.filter { it > 0 }
  val fast = if (known.size == cores && known.distinct().size > 1) known.count { it > known.min() } else cores / 2
  return fast.coerceIn(2, 6)
}

/** Why a transcription gave no text. */
internal class EngineError(val code: String, message: String) : Exception(message)

/**
 * The model, loaded once (the first dictation loads it while the person speaks) and kept loaded while harns runs, and
 * the transcriptions, one at a time on one thread, off the main thread. [cancel] stops the one in progress.
 */
internal object Engine {
  private val worker = Executors.newSingleThreadExecutor { Thread(it, "harns whisper") }
  private val jobs = AtomicLong()
  @Volatile private var current = 0L
  // touched only on [worker]
  private var handle = 0L
  private var loaded: File? = null
  @Volatile var loadMs = 0L
    private set

  private val threads by lazy {
    val cores = Runtime.getRuntime().availableProcessors()
    threadsFor((0 until cores).map { runCatching { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLong() }.getOrDefault(0L) }, cores)
  }

  private fun ensure(file: () -> File?) {
    if (handle != 0L) return
    val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
    val started = System.nanoTime()
    handle = Whisper.load(model.path, threads)
    if (handle == 0L) throw EngineError(if (Whisper.outOfMemory()) "memory" else "load",
      if (Whisper.outOfMemory()) "Not enough memory for the speech model" else "The speech model couldn't load")
    loaded = model
    loadMs = (System.nanoTime() - started) / 1_000_000
  }

  /** Loads the model now, if it isn't, so the next transcription doesn't wait for it; failures wait for that one. */
  fun prepare(file: () -> File?): Future<*> = worker.submit { runCatching { ensure(file) } }

  /** The text Whisper heard in [pcm] (16 kHz mono), or null when [cancel] stopped it. [file] is called on the worker,
   * where it may hash the model the first time (ModelStore.verified). */
  fun transcribe(file: () -> File?, pcm: FloatArray, hints: String?): Future<String?> {
    val job = jobs.incrementAndGet()
    current = job
    return worker.submit(Callable {
      if (current != job) return@Callable null
      ensure(file)
      val bytes = Whisper.transcribe(handle, pcm, pcm.size, hints, job)
      if (current != job) null
      else bytes?.toString(Charsets.UTF_8) ?: throw EngineError("failed", "Transcription failed (${Whisper.lastStatus()})")
    })
  }

  /** Stops the transcription in progress (and one queued), which then gives null. */
  fun cancel() {
    val job = current
    current = 0
    Whisper.abort(job)
  }

  /** Frees the model (before it's deleted). */
  fun unload(): Future<*> = worker.submit {
    if (handle != 0L) Whisper.free(handle)
    handle = 0L; loaded = null
  }
}
