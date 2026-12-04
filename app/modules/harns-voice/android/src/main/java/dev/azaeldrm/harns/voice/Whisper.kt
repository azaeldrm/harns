package dev.azaeldrm.harns.voice

import android.system.Os
import android.util.Log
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
  /** The library the loaded model belongs to: the GPU's (WhisperOpencl) when it could load there, else the CPU's. */
  @Volatile private var lib: WhisperLib = Whisper
  /** Where the GPU library keeps compiled kernels (set by the module from the app's cache folder). */
  @Volatile var kernelCache: File? = null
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
    // the GPU first (11 s of speech in ~2.8 s on the S24 Ultra against ~16 s on the CPU), the CPU when it can't
    handle = gpu()?.let { g -> g.load(model.path, threads).also { if (it != 0L) lib = g } } ?: 0L
    if (handle == 0L) {
      lib = Whisper
      handle = Whisper.load(model.path, threads)
    }
    if (handle == 0L) throw EngineError(if (Whisper.outOfMemory()) "memory" else "load",
      if (Whisper.outOfMemory()) "Not enough memory for the speech model" else "The speech model couldn't load")
    Log.i("harns-voice", "model on the ${if (lib === Whisper) "CPU" else "GPU"}")
    loaded = model
    loadMs = (System.nanoTime() - started) / 1_000_000
  }

  /** The GPU library, configured as it loads (openclSettings). Null when it can't load (no libOpenCL.so on this
   * phone, or an x86_64 build). */
  private fun gpu(): WhisperLib? = runCatching { WhisperOpencl.also { it.lastStatus() } }
    .getOrElse { Log.i("harns-voice", "no GPU engine: ${it.javaClass.simpleName}"); null }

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
      val bytes = lib.transcribe(handle, pcm, pcm.size, hints, job)
      if (current != job) null
      else bytes?.toString(Charsets.UTF_8) ?: throw EngineError("failed", "Transcription failed (${lib.lastStatus()})")
    })
  }

  /** Stops the transcription in progress (and one queued), which then gives null. */
  fun cancel() {
    val job = current
    current = 0
    lib.abort(job)
  }

  /** Frees the model (before it's deleted). */
  fun unload(): Future<*> = worker.submit {
    if (handle != 0L) lib.free(handle)
    handle = 0L; loaded = null; lib = Whisper
  }
}

/**
 * ggml's OpenCL settings, set before libharnsvoice_opencl.so first loads (ggml reads them once, as its context is
 * made): the Adreno's own attention path (xmem SDPA, ~1 s less per run), decoder attention on the GPU
 * (transcribe-opencl.patch, compiler E031.45+), low GPU priority so the phone's drawing goes first (at normal priority
 * the encoder held frames up to a second), and compiled kernels kept in the app's cache (Engine.kernelCache).
 */
internal fun openclSettings() {
  Os.setenv("GGML_OPENCL_XMEM_SDPA", "1", false)
  Os.setenv("GGML_OPENCL_A7X_FA_MIXED", "1", false)
  Os.setenv("GGML_OPENCL_PRIORITY", "low", false)
  Engine.kernelCache?.let { it.mkdirs(); Os.setenv("GGML_OPENCL_KERNEL_CACHE_DIR", it.path, false) }
}
