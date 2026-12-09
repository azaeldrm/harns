package dev.azaeldrm.harns.voice

import java.io.File

/** An engine library's JNI functions (src/main/cpp/harnsvoice.cpp): [SpeechCpu] on the CPU, [SpeechOpencl] on the GPU,
 * each its own library answering for its own class. */
internal interface SpeechLib {
  /** Where it runs, for the log: "GPU" or "CPU". */
  val processor: String
  /** A session, or 0 when it failed ([outOfMemory] says whether memory was why). */
  fun load(file: String, threads: Int): Long
  fun outOfMemory(): Boolean
  fun free(handle: Long)
  /** UTF-8 text, or null when it failed or [abort] stopped it. [hints] go in Whisper's prompt. */
  fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray?
  fun abort(job: Long)
  /** How the last transcription ended, by transcribe.cpp's name for it. */
  fun lastStatus(): String
  /**
   * Whisper with its encoder on the phone's NPU: the decoder from [file] (Whisper's own encoder weights left unloaded
   * where the engine can), the encoder from [encoderDir] (Qualcomm's encoder.onnx and encoder.bin) through ONNX
   * Runtime's QNN provider, whose libraries are in [libDir] (the app's native-library folder). Every transcription on
   * the session it gives encodes on the NPU, never on this library's own encoder. A session, or 0 when it failed;
   * [npuFailed] then says whether the NPU was why. Only the GPU library has it.
   */
  fun loadNpu(file: String, threads: Int, encoderDir: String, libDir: String): Long = 0L
  /** Whether the last [loadNpu] failed because the NPU encoder wouldn't open (rather than the decoder's file). */
  fun npuFailed(): Boolean = false
}

/** Why a transcription gave no text. */
internal class EngineError(val code: String, message: String) : Exception(message)

/** Where Whisper on the NPU's encoder is ([encoderDir], checked) and the folder of the app's native libraries ([libDir]). */
internal class NpuFiles(val encoderDir: String, val libDir: String)

/**
 * The model in an engine: loaded on the first of its [engines] that takes it (the GPU's, then the CPU's) and kept for
 * the next dictation. Only one is in memory: asking for another frees it first. A transcription that fails frees it, so
 * the next dictation loads it afresh instead of failing the same way until harns restarts (an engine left in a bad
 * state, such as the GPU after a driver or memory error).
 *
 * Whisper on the NPU ([ModelPin.encoder]) loads Whisper's file for the decoder with the encoder on the NPU
 * ([SpeechLib.loadNpu], encoder from [npuFiles]). When the NPU won't open it loads as plain Whisper instead, for the rest
 * of this run of harns; when a transcription on the NPU fails, that recording is transcribed again by plain Whisper and
 * the next dictation tries the NPU again. Either way [fellBack] says so, and the recording is never lost.
 * Used from one thread (Engine's worker), apart from [abort], [loadMs] and [loaded].
 */
internal class Session(
  private val engines: (ModelPin) -> List<SpeechLib>,
  private val threads: () -> Int,
  private val npuFiles: () -> NpuFiles? = { null },
  private val log: (String) -> Unit,
) {
  private var handle = 0L
  @Volatile private var lib: SpeechLib? = null
  @Volatile var loadMs = 0L
    private set

  /** The model in memory, if any. */
  @Volatile var loaded: ModelPin? = null
    private set
  /** Whether the model in memory encodes on the NPU. */
  private var onNpu = false
  /** The NPU wouldn't open in this run: Whisper on the NPU loads as plain Whisper until harns restarts. */
  private var npuBroken = false
  /** Whether the last transcription of Whisper on the NPU ran as plain Whisper instead. */
  @Volatile var fellBack = false
    private set

  /** Loads [pin]'s model from [file] when it isn't the one loaded. Whisper on the NPU that fell back after a failed
   * transcription loads on the NPU again. */
  fun ensure(pin: ModelPin, file: () -> File?): SpeechLib {
    lib?.let { if (handle != 0L && loaded == pin && (pin.encoder == null || onNpu || npuBroken)) return it }
    val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
    val npu = if (pin.encoder != null) npuFiles() ?: throw EngineError("noModel", "The speech model isn't on this phone") else null
    free()
    val started = System.nanoTime()
    if (npu != null && !npuBroken) {
      for (engine in engines(pin)) {
        handle = engine.loadNpu(model.path, threads(), npu.encoderDir, npu.libDir)
        if (handle != 0L) return loadedOn(engine, pin, started, true)
        if (engine.npuFailed()) {
          npuBroken = true
          log("${pin.id}: the NPU wouldn't open; Whisper on the ${engine.processor} until harns restarts")
          break
        }
      }
    }
    return loadPlain(pin, model, started)
  }

  private fun loadPlain(pin: ModelPin, model: File, started: Long): SpeechLib {
    var tried: SpeechLib? = null
    for (engine in engines(pin)) {
      tried = engine
      handle = engine.load(model.path, threads())
      if (handle != 0L) return loadedOn(engine, pin, started, false)
    }
    val oom = tried?.outOfMemory() == true
    throw EngineError(if (oom) "memory" else "load", if (oom) "Not enough memory for the speech model" else "The speech model couldn't load")
  }

  private fun loadedOn(engine: SpeechLib, pin: ModelPin, started: Long, npu: Boolean): SpeechLib {
    lib = engine
    loaded = pin
    onNpu = npu
    loadMs = (System.nanoTime() - started) / 1_000_000
    log(if (npu) "${pin.id} on the NPU and the ${engine.processor}" else if (pin.encoder != null) "${pin.id} fell back to the ${engine.processor}" else "${pin.id} on the ${engine.processor}")
    return engine
  }

  /** The text heard in [pcm], or null when [job] stopped being [current] (cancelled or replaced). */
  fun transcribe(pin: ModelPin, file: () -> File?, pcm: FloatArray, hints: String?, job: Long, current: () -> Long): String? {
    fellBack = false
    var engine = ensure(pin, file)
    if (current() != job) return null // cancelled while the model loaded
    var bytes = engine.transcribe(handle, pcm, pcm.size, if (pin.prompt) hints else null, job)
    if (current() != job) return null
    if (bytes == null && onNpu) {
      // the same recording once more by plain Whisper; the next dictation tries the NPU again
      log("${pin.id}: transcription failed on the NPU (${engine.lastStatus()}); this one runs as plain Whisper")
      free()
      val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
      engine = loadPlain(pin, model, System.nanoTime())
      if (current() != job) return null
      bytes = engine.transcribe(handle, pcm, pcm.size, if (pin.prompt) hints else null, job)
      if (current() != job) return null
    }
    fellBack = pin.encoder != null && !onNpu
    if (bytes != null) return bytes.toString(Charsets.UTF_8)
    val status = engine.lastStatus()
    free()
    log("transcription failed on the ${engine.processor} ($status); the model loads again next time")
    throw EngineError("failed", "Transcription failed ($status)")
  }

  /** Stops [job] if it's running. */
  fun abort(job: Long) {
    lib?.abort(job)
  }

  /** Frees the model, if one is loaded. */
  fun free() {
    val engine = lib
    if (engine != null && handle != 0L) engine.free(handle)
    handle = 0L
    lib = null
    loaded = null
    onNpu = false
  }
}
