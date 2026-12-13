package dev.azaeldrm.harns.voice

import android.system.Os
import java.util.concurrent.ConcurrentHashMap

/** transcribe.cpp through libharnsvoice.so (src/main/cpp/harnsvoice.cpp): dictation on the CPU (plus Cohere 2B CPU
 * decoder paired with [SpeechNpu] when Cohere 2B on NPU is chosen). */
internal object SpeechCpu : SpeechLib {
  init { System.loadLibrary("harnsvoice") }
  override val processor = "CPU"
  private val npuHandles = ConcurrentHashMap<Long, Long>()
  @Volatile private var npuOpenFailed = false

  private external fun nativeLoad(file: String, threads: Int): Long
  private external fun loadWithCohereNpu(file: String, threads: Int, encodeFn: Long, npuHandle: Long): Long
  private external fun nativeOutOfMemory(): Boolean
  private external fun nativeFree(handle: Long)
  private external fun nativeTranscribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, language: String?, job: Long): ByteArray?
  private external fun nativeLastDetectedLanguage(): String?
  private external fun nativeLastEncMs(): Double
  private external fun nativeLastDecMs(): Double

  override fun load(file: String, threads: Int): Long {
    npuOpenFailed = false
    return nativeLoad(file, threads)
  }

  override fun loadNpu(file: String, threads: Int, encoderDir: String, libDir: String, cacheDir: String?): Long {
    npuOpenFailed = false
    val cache = cacheDir ?: run { npuOpenFailed = true; return 0L }
    val npuHandle = runCatching { SpeechNpu.openCohere(encoderDir, cache, libDir) }.getOrDefault(0L)
    if (npuHandle == 0L) {
      npuOpenFailed = true
      return 0L
    }
    val session = loadWithCohereNpu(file, threads, SpeechNpu.cohereEncodeFn(), npuHandle)
    if (session == 0L) {
      SpeechNpu.closeCohere(npuHandle)
      return 0L
    }
    npuHandles[session] = npuHandle
    return session
  }

  override fun npuFailed(): Boolean = npuOpenFailed
  override fun outOfMemory(): Boolean = !npuOpenFailed && nativeOutOfMemory()
  override fun free(handle: Long) {
    nativeFree(handle)
    npuHandles.remove(handle)?.let { SpeechNpu.closeCohere(it) }
  }
  private external fun nativeLastTotalMs(): Double
  override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray? =
    transcribe(handle, pcm, count, hints, job, null)
  override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long, language: String?): ByteArray? {
    val npuHandle = npuHandles[handle]
    if (npuHandle != null) SpeechNpu.cohereBeginDictation(npuHandle)
    return nativeTranscribe(handle, pcm, count, hints, language, job)
  }
  override fun lastDetectedLanguage(): String? = nativeLastDetectedLanguage()
  override fun lastEncMs(): Double = nativeLastEncMs()
  override fun lastDecMs(): Double = nativeLastDecMs()
  external override fun abort(job: Long)
  external override fun lastStatus(): String
}

/** Progress callback invoked by JNI (`npu_encoder.cpp`) while compiling Cohere 2B windows on-device. Kept in R8. */
internal interface CoherePrepareListener {
  fun onProgress(window: String, part: Int, totalParts: Int, doneSteps: Int, totalSteps: Int)
}

/**
 * libharnsvoice_npu.so (src/main/cpp/npu_encoder.cpp): Whisper and Cohere 2B encoders on the Hexagon NPU through ONNX
 * Runtime's QNN provider. Loaded lazily only when an NPU model is chosen, so plain Whisper never pays
 * for libonnxruntime.so.
 */
internal object SpeechNpu {
  init { System.loadLibrary("harnsvoice_npu") }
  /** Opens Whisper encoder.onnx from [encoderDir] with QNN libraries in [libDir] (nativeLibraryDir); 0 on failure. */
  external fun open(encoderDir: String, libDir: String): Long
  external fun close(handle: Long)
  /** Native function pointer (transcribe_whisper_npu_encode_fn) passed into SpeechOpencl.loadWithNpu. */
  external fun encodeFn(): Long
  /** Whether the Cohere 2B 30 s window in [encoderDir] already has a verified compiled cache in [cacheDir]. */
  external fun cohereCacheReady(encoderDir: String, cacheDir: String): Boolean
  /** Compiles the Cohere 2B 30 s window into [cacheDir], reporting per-part progress to [listener]. */
  external fun prepareCohere(encoderDir: String, cacheDir: String, libDir: String, listener: CoherePrepareListener?): Boolean
  /** Signals an active [prepareCohere] to stop cleanly before the next part. */
  external fun cancelPrepareCohere()
  /** Compiles (if needed) and opens the Cohere 2B 30 s window from [encoderDir] into [cacheDir], keeping it loaded; 0 on failure. */
  external fun openCohere(encoderDir: String, cacheDir: String, libDir: String): Long
  external fun closeCohere(handle: Long)
  /** Native function pointer (transcribe_cohere_v2_npu_encode_fn) passed into SpeechCpu.loadWithCohereNpu. */
  external fun cohereEncodeFn(): Long
  external fun cohereBeginDictation(handle: Long)
  external fun cohereLogDictation(handle: Long, audioSamples: Int, decMs: Double, totalMs: Double)
}

/** libharnsvoice_opencl.so: dictation on the GPU, ggml's OpenCL backend (Qualcomm's Adreno kernels), the CPU for what
 * it can't run. Needs the phone's libOpenCL.so (the manifest's uses-native-library). */
internal object SpeechOpencl : SpeechLib {
  // ggml reads these once, as the library loads
  init { openclSettings(); System.loadLibrary("harnsvoice_opencl") }
  override val processor = "GPU"
  private val npuHandles = ConcurrentHashMap<Long, Long>()
  @Volatile private var npuOpenFailed = false

  private external fun nativeLoad(file: String, threads: Int): Long
  private external fun loadWithNpu(file: String, threads: Int, encodeFn: Long, npuHandle: Long): Long
  private external fun nativeOutOfMemory(): Boolean
  private external fun nativeFree(handle: Long)
  private external fun nativeTranscribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, language: String?, job: Long): ByteArray?
  private external fun nativeLastDetectedLanguage(): String?
  private external fun nativeLastEncMs(): Double
  private external fun nativeLastDecMs(): Double

  override fun load(file: String, threads: Int): Long {
    npuOpenFailed = false
    return nativeLoad(file, threads)
  }

  override fun loadNpu(file: String, threads: Int, encoderDir: String, libDir: String, cacheDir: String?): Long {
    npuOpenFailed = false
    val npuHandle = runCatching { SpeechNpu.open(encoderDir, libDir) }.getOrDefault(0L)
    if (npuHandle == 0L) {
      npuOpenFailed = true
      return 0L
    }
    val session = loadWithNpu(file, threads, SpeechNpu.encodeFn(), npuHandle)
    if (session == 0L) {
      SpeechNpu.close(npuHandle)
      return 0L
    }
    npuHandles[session] = npuHandle
    return session
  }

  override fun npuFailed(): Boolean = npuOpenFailed

  override fun outOfMemory(): Boolean = !npuOpenFailed && nativeOutOfMemory()

  override fun free(handle: Long) {
    nativeFree(handle)
    npuHandles.remove(handle)?.let { SpeechNpu.close(it) }
  }

  override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray? =
    transcribe(handle, pcm, count, hints, job, null)
  override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long, language: String?): ByteArray? =
    nativeTranscribe(handle, pcm, count, hints, language, job)
  override fun lastDetectedLanguage(): String? = nativeLastDetectedLanguage()
  override fun lastEncMs(): Double = nativeLastEncMs()
  override fun lastDecMs(): Double = nativeLastDecMs()
  external override fun abort(job: Long)
  external override fun lastStatus(): String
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
