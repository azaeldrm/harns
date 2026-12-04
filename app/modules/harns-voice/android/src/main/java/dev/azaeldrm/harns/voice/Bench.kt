package dev.azaeldrm.harns.voice

import android.content.Context
import android.os.Build
import android.os.SystemClock
import java.io.File

/*
 * BENCHMARK (Settings › Voice input › Voice benchmark). Everything in this file is for the voice benchmark only;
 * dictation (Engine, Whisper) never touches it. Once the owner's results pick a configuration, that one becomes the
 * default and the rest of this file, bench.cpp and bench-engines.cmake go.
 *
 * The benchmark transcribes a bundled ~11 s clip (assets/harns-voice-bench.wav: President Kennedy's 1961 inaugural
 * address, a US government work in the public domain) with one engine library, model and thread count at a time:
 * the model's load, then warm-up runs, then timed runs. The libraries other than libharnsvoice.so are built for arm64
 * only (bench-engines.cmake) and load on demand; one that can't load or run says why instead.
 */

/** libharnsvoice_i8mm.so: the CPU engine built for Armv8.6 with i8mm. */
internal object WhisperI8mm : WhisperLib {
  init { System.loadLibrary("harnsvoice_i8mm") }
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

/** libharnsvoice_vulkan.so: ggml's Vulkan backend (the GPU), CPU for what it can't run. */
internal object WhisperVulkan : WhisperLib {
  init { System.loadLibrary("harnsvoice_vulkan") }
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

/** libharnsvoice_opencl.so: ggml's OpenCL backend (Qualcomm's Adreno kernels), CPU for what it can't run. Needs the
 * phone's libOpenCL.so (the manifest's uses-native-library). */
internal object WhisperOpencl : WhisperLib {
  // configured before it loads, whoever loads it first (dictation or the benchmark): ggml reads these once
  init { openclSettings(); System.loadLibrary("harnsvoice_opencl") }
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

/** One configuration, as the benchmark screen sends it (src/services/voice-bench.ts). */
internal data class BenchSpec(val id: String, val engine: String, val model: String, val threads: Int, val gpu: Boolean)

/** What one configuration gave: either a reason it couldn't run, or its timings and text. */
internal sealed interface BenchOutcome {
  data class Unavailable(val reason: String) : BenchOutcome
  data class Done(val loadMs: Long, val runsMs: List<Long>, val encodeMs: List<Float>, val decodeMs: List<Float>, val text: String?,
                  val device: String, val splits: String, val status: String) : BenchOutcome
}

internal object Bench {
  const val CLIP = "harns-voice-bench.wav"
  private const val PREFS = "harns-voice-bench"

  /** Why [engine] can't run on this phone, or null when it may: the ABI, the CPU's features, the library's load. */
  fun unavailable(engine: String, abi: String = Build.SUPPORTED_ABIS.firstOrNull() ?: "?", cpuFeatures: () -> Set<String> = ::cpuFeatures): String? {
    if (engine != "cpu" && abi != "arm64-v8a") return "built for arm64 phones only (this is $abi)"
    if (engine == "i8mm" && "i8mm" !in cpuFeatures()) return "this CPU has no i8mm"
    return null
  }

  /** The library for [engine], loaded now; throws with the loader's reason when it can't load. */
  fun lib(engine: String): WhisperLib = try {
    when (engine) {
      "cpu" -> Whisper
      "i8mm" -> WhisperI8mm
      "vulkan" -> WhisperVulkan
      "opencl" -> WhisperOpencl
      else -> throw IllegalArgumentException("no engine $engine")
    }
  } catch (e: LinkageError) {
    // the first access fails with the loader's error; later ones with NoClassDefFoundError
    throw IllegalStateException("library didn't load: ${why(e)}", e)
  }

  private fun cpuFeatures(): Set<String> = runCatching {
    File("/proc/cpuinfo").readLines().firstOrNull { it.startsWith("Features") }?.substringAfter(':')?.trim()?.split(' ')?.toSet()
  }.getOrNull() ?: emptySet()

  @Volatile private var job = 0L
  @Volatile private var running: WhisperLib? = null
  /** The configuration under way in this process (its "running" mark in the preferences is then no crash). */
  @Volatile private var active: String? = null

  /** Runs [spec] on [model] over [pcm]: load, [warmups] untimed runs, [runs] timed ones, then frees the model. Blocking;
   * call it off the main thread. [stopped] is checked between runs. */
  fun run(context: Context, spec: BenchSpec, model: File, pcm: FloatArray, warmups: Int, runs: Int, stopped: () -> Boolean): BenchOutcome {
    unavailable(spec.engine)?.let { return BenchOutcome.Unavailable(it) }
    val lib = try { lib(spec.engine) } catch (e: Exception) { return BenchOutcome.Unavailable(e.message ?: "library didn't load") }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    // if this configuration takes the app down (a GPU driver's abort), the next benchmark knows which one it was
    active = spec.id
    prefs.edit().putString("running", spec.id).commit()
    try {
      val started = SystemClock.elapsedRealtime()
      val handle = lib.benchLoad(model.path, spec.threads, spec.gpu)
      val loadMs = SystemClock.elapsedRealtime() - started
      if (handle == 0L) return BenchOutcome.Unavailable("didn't load: ${lib.benchReason().ifEmpty { if (lib.outOfMemory()) "out of memory" else "unknown" }}")
      running = lib
      try {
        val device = lib.benchDevice(handle)
        var text: String? = null
        var splits = ""
        val times = mutableListOf<Long>(); val encode = mutableListOf<Float>(); val decode = mutableListOf<Float>()
        for (i in 0 until warmups + runs) {
          if (stopped()) return BenchOutcome.Unavailable("stopped")
          val mine = ++job
          lib.benchTimings(handle) // resets the session's timings
          val t0 = SystemClock.elapsedRealtime()
          val bytes = lib.transcribe(handle, pcm, pcm.size, null, mine)
          val ms = SystemClock.elapsedRealtime() - t0
          if (bytes == null) return BenchOutcome.Unavailable(if (stopped()) "stopped" else "transcription failed (${lib.lastStatus()})")
          val t = lib.benchTimings(handle)
          if (i == 0) splits = lib.benchSplits()
          if (i >= warmups) { times += ms; encode += t[1]; decode += t[2] }
          text = bytes.toString(Charsets.UTF_8).trim()
        }
        return BenchOutcome.Done(loadMs, times, encode, decode, text, device, splits, lib.lastStatus())
      } finally {
        running = null
        lib.free(handle)
      }
    } finally {
      prefs.edit().remove("running").commit()
      active = null
    }
  }

  /** Stops the run in progress at its next decode step. */
  fun stop() { running?.abort(job) }

  /** The configurations that were running when the app last closed without finishing them (most likely crashed it),
   * kept until [forgetCrashes]. */
  fun crashed(context: Context): Set<String> {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val left = prefs.getString("running", null)
    val known = prefs.getStringSet("crashed", emptySet()).orEmpty()
    if (left == null || active != null) return known
    val all = known + left
    prefs.edit().remove("running").putStringSet("crashed", all).commit()
    return all
  }

  fun forgetCrashes(context: Context) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("crashed").commit()
  }

  /** The bundled clip's samples. */
  fun clip(context: Context): FloatArray = Wav.samples(context.assets.open(CLIP).use { it.readBytes() }).also { clipMs = it.size * 1000L / RATE }
  /** The clip's length, once [clip] has read it. */
  @Volatile var clipMs = 0L
    private set
}
