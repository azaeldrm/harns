package dev.azaeldrm.harns.voice

import java.io.File
import java.util.Locale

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
  /** Same as [transcribe], with an optional BCP-47 short [language] code carried from an earlier streaming piece. */
  fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long, language: String?): ByteArray? =
    transcribe(handle, pcm, count, hints, job)
  fun abort(job: Long)
  /** How the last transcription ended, by transcribe.cpp's name for it. */
  fun lastStatus(): String
  /** Detected language code from the last transcription (e.g. "en" for Whisper; null when not reported). */
  fun lastDetectedLanguage(): String? = null
  /** Encoder time (ms) from the last transcription, for harns-voice piece logging. */
  fun lastEncMs(): Double = 0.0
  /** Decoder time (ms) from the last transcription, for harns-voice piece logging. */
  fun lastDecMs(): Double = 0.0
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

/** One transcribed piece with engine timings, optional detected language (never logged as words), and where it ran. */
internal class PieceResult(val text: String, val encMs: Double, val decMs: Double, val language: String?, val processor: String)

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

  /** Where the model in memory runs: "NPU", "GPU" or "CPU" ("CPU" before any model loads). */
  val processor: String get() = if (onNpu) "NPU" else lib?.processor ?: "CPU"

  /** Loads [pin]'s model from [file] when it isn't the one loaded. Whisper on the NPU that fell back after a failed
   * transcription loads on the NPU again unless [allowNpu] is false (staying on fallback for the rest of one streaming
   * dictation). */
  fun ensure(pin: ModelPin, file: () -> File?, allowNpu: Boolean = true): SpeechLib {
    lib?.let {
      if (handle != 0L && loaded == pin && (pin.encoder == null || onNpu || npuBroken || !allowNpu)) return it
    }
    val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
    val npu = if (pin.encoder != null && allowNpu) npuFiles() ?: throw EngineError("noModel", "The speech model isn't on this phone") else null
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

  /** One piece's text, timings and detected language, or null when [job] stopped being [current] (cancelled or replaced). */
  fun transcribePiece(
    pin: ModelPin,
    file: () -> File?,
    pcm: FloatArray,
    hints: String?,
    language: String?,
    job: Long,
    current: () -> Long,
    allowNpu: Boolean = true,
  ): PieceResult? {
    fellBack = false
    var engine = ensure(pin, file, allowNpu)
    if (current() != job) return null // cancelled while the model loaded
    var bytes = engine.transcribe(handle, pcm, pcm.size, if (pin.prompt) hints else null, job, language)
    if (current() != job) return null
    if (bytes == null && onNpu) {
      // the same piece once more by plain Whisper; subsequent pieces in this dictation stay on plain Whisper, and the next dictation tries the NPU again
      log("${pin.id}: transcription failed on the NPU (${engine.lastStatus()}); this one runs as plain Whisper")
      free()
      val model = file() ?: throw EngineError("noModel", "The speech model isn't on this phone")
      engine = loadPlain(pin, model, System.nanoTime())
      if (current() != job) return null
      bytes = engine.transcribe(handle, pcm, pcm.size, if (pin.prompt) hints else null, job, language)
      if (current() != job) return null
    }
    fellBack = pin.encoder != null && !onNpu
    if (bytes != null) {
      return PieceResult(bytes.toString(Charsets.UTF_8), engine.lastEncMs(), engine.lastDecMs(), engine.lastDetectedLanguage(), processor)
    }
    val status = engine.lastStatus()
    free()
    log("transcription failed on the ${engine.processor} ($status); the model loads again next time")
    throw EngineError("failed", "Transcription failed ($status)")
  }

  /** The text heard in [pcm], or null when [job] stopped being [current] (cancelled or replaced). */
  fun transcribe(pin: ModelPin, file: () -> File?, pcm: FloatArray, hints: String?, job: Long, current: () -> Long): String? =
    transcribePiece(pin, file, pcm, hints, language = null, job = job, current = current, allowNpu = true)?.text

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

/** Assembled output of one streaming (or single-piece) dictation. */
internal class StreamSummary(
  val text: String,
  val pieces: Int,
  val totalMs: Long,
  val fellBack: Boolean,
)

/**
 * Coordinates pieces of one dictation on [session]'s single worker thread: carries detected language from piece 0 to
 * later pieces where the engine reports one (Whisper), keeps hints on every piece, merges pieces across pauses and
 * overlap cuts, keeps an NPU fallback sticky for the rest of the dictation without losing or duplicating pieces,
 * and logs per-piece and per-dictation timings to [log] (never spoken words).
 */
internal class StreamRunner(
  private val session: Session,
  private val pin: ModelPin,
  private val file: () -> File?,
  private val startHints: String?,
  private val job: Long,
  private val current: () -> Long,
  private val clockMs: () -> Long,
  private val log: (String) -> Unit,
  private val pathLabel: String = "stream",
) {
  private var assembled = ""
  private var lockedLanguage: String? = null
  private var pieces = 0
  private var totalComputeMs = 0L
  private var fellBackInRun = false
  private var failed: Throwable? = null

  /** Transcribes one piece; returns false when cancelled or after a prior failure. */
  fun processPiece(piece: AudioPiece, hints: String? = startHints, queuedAtMs: Long = -1L): Boolean {
    if (failed != null) {
      log("piece ${piece.index} skipped: an earlier piece failed (${failed?.message})")
      return false
    }
    if (current() != job) {
      log("piece ${piece.index} skipped: this dictation is no longer current (cancelled or replaced)")
      return false
    }
    val t0 = clockMs()
    val queuedMs = if (queuedAtMs >= 0) maxOf(0L, t0 - queuedAtMs) else -1L
    val result = try {
      session.transcribePiece(pin, file, piece.pcm, hints, lockedLanguage, job, current, allowNpu = !fellBackInRun)
    } catch (e: Throwable) {
      failed = e
      log("piece ${piece.index} failed: ${e.message}; later pieces of this dictation are skipped")
      return false
    } ?: run {
      log("piece ${piece.index} stopped: cancelled while transcribing")
      return false
    }
    val wallMs = clockMs() - t0
    if (session.fellBack) fellBackInRun = true
    if (lockedLanguage == null && !result.language.isNullOrBlank()) {
      lockedLanguage = result.language
    }
    val pieceText = result.text.trim()
    assembled = if (assembled.isEmpty()) pieceText else mergeChunkTexts(assembled, pieceText, piece.hasOverlap, hints)
    pieces++
    totalComputeMs += wallMs
    val s0 = String.format(Locale.US, "%.2f", piece.startSample.toDouble() / RATE)
    val s1 = String.format(Locale.US, "%.2f", piece.endSample.toDouble() / RATE)
    val enc = String.format(Locale.US, "%.1f", result.encMs)
    val dec = String.format(Locale.US, "%.1f", result.decMs)
    val langPart = lockedLanguage?.let { " lang=$it" } ?: ""
    val ovPart = if (piece.hasOverlap) " ov=1" else ""
    val queuedPart = if (queuedMs >= 0) " queued_ms=$queuedMs" else ""
    log("piece: model=${pin.id} i=${piece.index} range=$s0..${s1}s reason=${piece.reason.label}$ovPart enc_ms=$enc dec_ms=$dec wall_ms=$wallMs$queuedPart$langPart")
    return true
  }

  /** Transcribes a whole batch of offline-split [pieces] at stop (a whole recording over 30 s that gave no background piece) and finishes. */
  fun transcribeBatch(pieces: List<AudioPiece>, audioMs: Long, finalHints: String?, waitAfterStopMs: () -> Long, loadWaitMs: Long): StreamSummary? {
    if (pieces.isEmpty()) return finish(null, audioMs, finalHints, waitAfterStopMs, loadWaitMs)
    for (i in 0 until pieces.size - 1) {
      if (!processPiece(pieces[i], finalHints ?: startHints)) {
        failed?.let { throw it }
        return null
      }
    }
    return finish(pieces.last(), audioMs, finalHints, waitAfterStopMs, loadWaitMs)
  }

  /** Finishes the dictation with optional [tail], logging per-dictation timings; returns null when cancelled. */
  fun finish(tail: AudioPiece?, audioMs: Long, finalHints: String?, waitAfterStopMs: () -> Long, loadWaitMs: Long): StreamSummary? {
    if (current() != job) return null
    failed?.let { throw it }
    if (tail != null) {
      if (!processPiece(tail, finalHints ?: startHints)) {
        failed?.let { throw it }
        return null
      }
    }
    if (current() != job) return null
    val waitMs = waitAfterStopMs()
    val audioS = String.format(Locale.US, "%.2f", audioMs / 1000.0)
    log("dictation: model=${pin.id} path=$pathLabel audio=${audioS}s pieces=$pieces wait_after_stop_ms=$waitMs total_ms=$totalComputeMs load_wait_ms=$loadWaitMs fell_back=$fellBackInRun")
    return StreamSummary(assembled, pieces, totalComputeMs, fellBackInRun)
  }
}
