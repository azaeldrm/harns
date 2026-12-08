package dev.azaeldrm.harns.voice

import android.system.Os
import android.util.Log
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicLong

/** transcribe.cpp's Whisper, through libharnsvoice.so (src/main/cpp/harnsvoice.cpp): dictation on the CPU. */
internal object Whisper : WhisperLib {
  init { System.loadLibrary("harnsvoice") }
  override val processor = "CPU"
  external override fun load(file: String, threads: Int): Long
  external override fun outOfMemory(): Boolean
  external override fun free(handle: Long)
  external override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray?
  external override fun abort(job: Long)
  external override fun lastStatus(): String
}

/** libharnsvoice_opencl.so: dictation on the GPU, ggml's OpenCL backend (Qualcomm's Adreno kernels), the CPU for what
 * it can't run. Needs the phone's libOpenCL.so (the manifest's uses-native-library). */
internal object WhisperOpencl : WhisperLib {
  // ggml reads these once, as the library loads
  init { openclSettings(); System.loadLibrary("harnsvoice_opencl") }
  override val processor = "GPU"
  external override fun load(file: String, threads: Int): Long
  external override fun outOfMemory(): Boolean
  external override fun free(handle: Long)
  external override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray?
  external override fun abort(job: Long)
  external override fun lastStatus(): String
}

/**
 * The model, loaded once (the first dictation loads it while the person speaks) and kept loaded while harns runs, and
 * the transcriptions, one at a time on one thread, off the main thread. [cancel] stops the one in progress.
 */
internal object Engine {
  private val worker = Executors.newSingleThreadExecutor { Thread(it, "harns whisper") }
  private val jobs = AtomicLong()
  @Volatile private var current = 0L
  /** Where the GPU library keeps compiled kernels (set by the module from the app's cache folder). */
  @Volatile var kernelCache: File? = null
  val loadMs get() = session.loadMs

  private val threads by lazy {
    val cores = Runtime.getRuntime().availableProcessors()
    threadsFor((0 until cores).map { runCatching { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLong() }.getOrDefault(0L) }, cores)
  }

  /** The GPU library, configured as it loads (openclSettings). Null when it can't load (no libOpenCL.so on this
   * phone, or an x86_64 build). */
  private fun gpu(): WhisperLib? = runCatching { WhisperOpencl.also { it.lastStatus() } }
    .getOrElse { Log.i("harns-voice", "no GPU engine: ${it.javaClass.simpleName}"); null }

  /** The model, on the GPU when it loads there (11 s of speech in ~2.8 s on the S24 Ultra against ~16 s on the CPU). */
  private val session = Session({ listOfNotNull(gpu(), Whisper) }, { threads }) { Log.i("harns-voice", it) }

  /** Loads the model now, if it isn't, so the next transcription doesn't wait for it; failures wait for that one. */
  fun prepare(file: () -> File?): Future<*> = worker.submit { runCatching { session.ensure(file) } }

  /** The text Whisper heard in [pcm] (16 kHz mono), or null when [cancel] stopped it. [file] is called on the worker,
   * where it may hash the model the first time (ModelStore.verified). */
  fun transcribe(file: () -> File?, pcm: FloatArray, hints: String?): Future<String?> {
    val job = jobs.incrementAndGet()
    current = job
    return worker.submit(Callable {
      if (current != job) return@Callable null
      session.transcribe(file, pcm, hints, job) { current }
    })
  }

  /** Stops the transcription in progress (and one queued), which then gives null. */
  fun cancel() {
    val job = current
    current = 0
    session.abort(job)
  }

  /** Frees the model (before it's deleted). */
  fun unload(): Future<*> = worker.submit { session.free() }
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
