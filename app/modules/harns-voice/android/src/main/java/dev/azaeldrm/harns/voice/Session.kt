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
}

/** Why a transcription gave no text. */
internal class EngineError(val code: String, message: String) : Exception(message)

/**
 * The model in an engine: loaded on the first of its [engines] that takes it (the GPU's, then the CPU's) and kept for
 * the next dictation. Only one is in memory: asking for another frees it first. A transcription that fails frees it, so
 * the next dictation loads it afresh instead of failing the same way until harns restarts (an engine left in a bad
 * state, such as the GPU after a driver or memory error).
 * Used from one thread (Engine's worker), apart from [abort], [loadMs] and [loaded].
 */
internal class Session(
  private val engines: (ModelPin) -> List<SpeechLib>,
  private val threads: () -> Int,
  private val log: (String) -> Unit,
) {
  private var handle = 0L
  @Volatile private var lib: SpeechLib? = null
  @Volatile var loadMs = 0L
    private set

  /** The model in memory, if any. */
  @Volatile var loaded: ModelPin? = null
    private set

  /** Loads [pin]'s model from [file] when it isn't the one loaded. */
  fun ensure(pin: ModelPin, file: () -> File?): SpeechLib {
    lib?.let { if (handle != 0L && loaded == pin) return it }
    val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
    free()
    val started = System.nanoTime()
    var tried: SpeechLib? = null
    for (engine in engines(pin)) {
      tried = engine
      handle = engine.load(model.path, threads())
      if (handle != 0L) {
        lib = engine
        loaded = pin
        loadMs = (System.nanoTime() - started) / 1_000_000
        log("${pin.id} on the ${engine.processor}")
        return engine
      }
    }
    val oom = tried?.outOfMemory() == true
    throw EngineError(if (oom) "memory" else "load", if (oom) "Not enough memory for the speech model" else "The speech model couldn't load")
  }

  /** The text heard in [pcm], or null when [job] stopped being [current] (cancelled or replaced). */
  fun transcribe(pin: ModelPin, file: () -> File?, pcm: FloatArray, hints: String?, job: Long, current: () -> Long): String? {
    val engine = ensure(pin, file)
    if (current() != job) return null // cancelled while the model loaded
    val bytes = engine.transcribe(handle, pcm, pcm.size, if (pin.prompt) hints else null, job)
    if (current() != job) return null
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
  }
}
