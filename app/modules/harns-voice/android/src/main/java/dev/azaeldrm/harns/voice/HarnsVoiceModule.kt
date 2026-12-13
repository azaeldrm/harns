package dev.azaeldrm.harns.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors

/**
 * On-phone speech to text: harns records (Recorder) and the chosen model, Whisper large-v3-turbo, Whisper small (the
 * CPU-only phone's choice), Cohere Transcribe 2.0-nano, Whisper with its encoder on the NPU or experimental Cohere
 * Transcribe 2.0 (2B) on the NPU (both Snapdragon 8 Gen 3 phones only), turns it into text (Engine, transcribe.cpp),
 * once the person has downloaded it (ModelStore). Each call names its model (ModelPin.id). Nothing leaves the phone.
 */
class HarnsVoiceModule : Module() {
  init {
    CohereNpu.configureHost(BuildConfig.COHERE_HOST)
  }

  private sealed interface CoherePrep {
    data object Idle : CoherePrep
    data class Running(val percent: Int) : CoherePrep
    /** [detail] says why, when Settings can tell the person what to do. */
    data class Failed(val detail: String? = null) : CoherePrep
  }

  private val stores = ModelPin.stored.associateWith { ModelStore(it) }
  private var recorder: Recorder? = null
  private var activeStream: Engine.StreamHandle? = null
  private val main = Handler(Looper.getMainLooper())
  // waits for a recording to stop (Recorder.finish blocks) off the JS thread
  private val stopper = Executors.newSingleThreadExecutor { Thread(it, "harns stop") }
  @Volatile private var coherePrep: CoherePrep = CoherePrep.Idle
  @Volatile private var coherePrepGen = 0

  private val context get() = appContext.reactContext ?: throw CodedException("noContext", "harns isn't running", null)
  private fun pin(id: String) = ModelPin.named(id) ?: throw CodedException("noModel", "harns has no speech model called $id", null)
  private fun store(pin: ModelPin) = stores.getValue(pin)
  /** The GGUF file a model reads: [ModelPin.decoderPin] for NPU models, whose encoder comes as Engine.npuFiles. */
  private fun file(pin: ModelPin): () -> File? = { store(pin.decoderPin ?: pin).verified(context) }
  /** Whether the NPU models run on this phone (ModelPin.npuSupported). */
  private val npuSupported by lazy { ModelPin.npuSupported(Build.SUPPORTED_ABIS.toList(), Build.SOC_MODEL, Build.BOARD) }
  /** Whether this phone can load the GPU engine: an Adreno/Intel GPU, or an NPU-capable Snapdragon (Whisper on the NPU
   * needs the GPU library); false on a Mali phone. */
  private val gpuEngineUsable by lazy { ModelPin.gpuEngineUsable(Build.SOC_MANUFACTURER, npuSupported) }
  /** Cache folder for on-device compiled Cohere 2B QNN context binaries (invalidated on pin, QNN, ORT, finalization mode, or OS update). */
  private val cohereCacheName by lazy {
    CohereNpu.cacheDirName(CohereNpu.encoder.key, CohereNpu.QNN_RUNTIME_VERSION, CohereNpu.ORT_VERSION, Build.FINGERPRINT)
  }
  private fun cohereCacheDir(ctx: Context) = File(ctx.applicationContext.noBackupFilesDir, cohereCacheName)
  /** File-only check so Settings never loads libonnxruntime.so just to read Cohere 2B's readiness. */
  private fun cohereCacheReady(ctx: Context): Boolean {
    val root = cohereCacheDir(ctx)
    return CohereBucket.entries.all { bucket ->
      val dir = File(root, bucket.prefix)
      File(dir, ".ready").isFile && (0..3).all { p -> File(dir, "${bucket.prefix}_part$p.onnx").let { it.isFile && it.length() > 0 } }
    }
  }
  /** Whether [pin] has every file it reads on the phone (not yet checked). */
  private fun installed(ctx: Context, pin: ModelPin) = store(pin).installed(ctx) != null &&
    (pin.encoder == null || npuSupported && store(pin.decoderPin!!).installed(ctx) != null)
  private fun failedRecordingFile(ctx: Context) = File(ctx.applicationContext.cacheDir, "last-failed-recording.wav")

  private fun notifyCohere() {
    main.post { runCatching { sendEvent("onDownload", describe(ModelPin.cohere2bNpu)) } }
  }

  /** Compiles the Cohere 2B 30 s window after download finishes, reporting progress to Settings. */
  private fun startCoherePrepare(ctx: Context) {
    val app = ctx.applicationContext
    if (!npuSupported) return
    val encDir = store(ModelPin.cohere2bNpu).installed(app) ?: return
    if (store(ModelPin.cohere2b).installed(app) == null) return
    if (cohereCacheReady(app)) { coherePrep = CoherePrep.Idle; notifyCohere(); return }
    val gen: Int
    synchronized(this) {
      if (coherePrep is CoherePrep.Running) return
      gen = ++coherePrepGen
      coherePrep = CoherePrep.Running(0)
    }
    notifyCohere()
    val cacheDir = cohereCacheDir(app)
    val libDir = app.applicationInfo.nativeLibraryDir
    val listener = object : CoherePrepareListener {
      override fun onProgress(window: String, part: Int, totalParts: Int, doneSteps: Int, totalSteps: Int) {
        if (coherePrepGen != gen) return
        val pct = if (totalSteps <= 0) 0 else (doneSteps * 100 / totalSteps).coerceIn(0, 99)
        coherePrep = CoherePrep.Running(pct)
        notifyCohere()
      }
    }
    stopper.execute {
      // checked here, after start-up's clean-up of older caches has run on this thread
      val compiled = cacheDir.walk().filter { it.isFile }.sumOf { it.length() }
      CohereNpu.lacksSpaceToPrepare(app.noBackupFilesDir.usableSpace, compiled)?.let { why ->
        synchronized(this) {
          if (coherePrepGen == gen) coherePrep = CoherePrep.Failed("not enough space, $why")
        }
        notifyCohere()
        return@execute
      }
      val verifiedEnc = store(ModelPin.cohere2bNpu).verified(app)
      val verifiedDec = store(ModelPin.cohere2b).verified(app)
      val ok = if (verifiedEnc != null && verifiedDec != null && coherePrepGen == gen) {
        runCatching { Engine.prepareCohere(verifiedEnc.path, cacheDir.path, libDir, listener).get() }.getOrDefault(false)
      } else false
      synchronized(this) {
        if (coherePrepGen != gen) return@synchronized
        if (ok && cohereCacheReady(app)) {
          coherePrep = CoherePrep.Idle
        } else {
          cacheDir.deleteRecursively()
          coherePrep = CoherePrep.Failed()
        }
      }
      notifyCohere()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HarnsVoice")

    Events("onLevel", "onDownload")

    OnCreate {
      // compiled GPU kernels survive app runs (the first load compiles them; later ones read them back)
      appContext.reactContext?.let { ctx ->
        Engine.kernelCache = File(ctx.cacheDir, "opencl-kernels")
        val app = ctx.applicationContext
        Engine.npuFiles = { pin ->
          val libDir = app.applicationInfo.nativeLibraryDir
          when (pin) {
            ModelPin.whisperNpu -> store(pin).verified(app)?.let { NpuFiles(it.path, libDir) }
            ModelPin.cohere2bNpu -> store(pin).verified(app)?.let { NpuFiles(it.path, libDir, cohereCacheDir(app).path) }
            else -> null
          }
        }
        // Decoder-only Cohere 2B NPU falls back to another installed model.
        Engine.fallbackModel = { _ -> ModelPin.fallback { p -> store(p).verified(app) } }
      }
      stores.forEach { (pin, store) ->
        store.onChange = {
          main.post {
            if (pin in ModelPin.all) sendEvent("onDownload", describe(pin))
            // An NPU model shows its encoder and backing decoder GGUF as one download
            ModelPin.all.filter { it.decoderPin == pin }.forEach { sendEvent("onDownload", describe(it)) }
          }
          // When both Cohere 2B encoder and decoder finish downloading, compile the 30 s NPU window automatically.
          if (pin == ModelPin.cohere2bNpu || pin == ModelPin.cohere2b) {
            appContext.reactContext?.let { ctx ->
              if (installed(ctx, ModelPin.cohere2bNpu) && !cohereCacheReady(ctx) && coherePrep is CoherePrep.Idle) {
                startCoherePrepare(ctx)
              }
            }
          }
        }
      }
      // Migrate byte-identical shared Cohere weights before removing stale folders, models no pin names, graphs, and
      // compiled QNN caches.
      appContext.reactContext?.applicationContext?.noBackupFilesDir?.let { dir ->
        stopper.execute {
          val migrated = CohereNpu.encoder.migrateReusable(dir)
          ModelPin.leftovers(dir.list()?.toList().orEmpty(), cohereCacheName).forEach { File(dir, it).deleteRecursively() }
          if (migrated > 0) {
            Log.i("harns-voice", "migrated $migrated shared Cohere encoder weight files to ${CohereNpu.encoder.partName}")
            notifyCohere()
          }
        }
      }
    }

    OnDestroy { recorder?.cancel(); recorder = null; activeStream?.cancel(); activeStream = null; runCatching { Engine.cancel() } }

    /** Whether this phone has the NPU the NPU models are built for. */
    Function("npuSupported") { npuSupported }

    /** Whether Whisper can run on this phone's GPU (ggml's Adreno or Intel kernels); false on a Mali phone, whose
     * dictation loads the CPU engine directly. */
    Function("gpuSupported") { gpuEngineUsable }

    /** Whether this build was given a host for Cohere 2B's files (app/model-host.local); without one it isn't offered. */
    Function("cohereHosted") { CohereNpu.encoder.configured }

    /** A model's state for Settings: status, percent, bytes on the phone and the full size. */
    Function("modelState") { model: String ->
      val pin = pin(model)
      store(pin).refresh(context)
      pin.decoderPin?.let { store(it).refresh(context) }
      describe(pin)
    }

    /** Starts (or resumes) the download; with mobileData, on mobile data too. Progress comes as onDownload. An NPU
     * model downloads its encoder and, when it isn't on the phone, its decoder GGUF, side by side. */
    Function("downloadModel") { model: String, mobileData: Boolean? ->
      val pin = pin(model)
      val enc = pin.encoder
      if (enc != null) {
        // a build with no model host offers no Cohere 2B: nothing is downloaded and no host is tried
        if (!npuSupported || !enc.configured) return@Function
        if (pin == ModelPin.cohere2bNpu) {
          if (coherePrep is CoherePrep.Failed) coherePrep = CoherePrep.Idle
          if (installed(context, pin) && !cohereCacheReady(context)) {
            startCoherePrepare(context)
            return@Function
          }
        }
        pin.decoderPin?.let { store(it).download(context, mobileData == true) }
      }
      store(pin).download(context, mobileData == true)
    }

    /** Whether model downloads may use mobile data without asking (Settings › Speech to text). Turning it on resumes
     * any downloads already waiting for Wi-Fi. */
    Function("setMobileDataDownloads") { allow: Boolean ->
      val app = context.applicationContext
      ModelStore.setAllowMobileData(app, allow)
      if (allow) stores.values.forEach { it.resumeIfWaiting(app) }
    }

    /** Deletes a model's file or partial download (Whisper on NPU keeps Whisper's file; Cohere 2B on NPU also cancels
     * any active compile and deletes its backing decoder GGUF and cached QNN context binaries). */
    AsyncFunction("deleteModel") { model: String ->
      val pin = pin(model)
      if (pin == ModelPin.cohere2bNpu) {
        synchronized(this) { coherePrepGen++; coherePrep = CoherePrep.Idle }
        runCatching { SpeechNpu.cancelPrepareCohere() }
      }
      val users = ModelPin.all.filter { it == pin || it.decoderPin == pin }
      if (recorder?.pin in users || Engine.loadedPin in users) {
        recorder?.cancel(); recorder = null
        activeStream?.cancel(); activeStream = null
        Engine.cancel()
      }
      Engine.unload(*users.toTypedArray()).get()
      store(pin).delete(context)
      if (pin.ownsDecoder) {
        pin.decoderPin?.let { store(it).delete(context) }
        if (pin == ModelPin.cohere2bNpu) cohereCacheDir(context).deleteRecursively()
      }
      if (pin == ModelPin.cohere2bNpu) notifyCohere()
    }

    /** Opens the microphone and starts recording for [model], which loads meanwhile; finished stretches are transcribed
     * in the background with [hints]. Rejects with code permission, noModel or mic. */
    AsyncFunction("start") { model: String, hints: String? ->
      val ctx = context
      val pin = pin(model)
      if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
        throw CodedException("permission", "harns may not use the microphone", null)
      store(pin).refresh(ctx)
      if (!installed(ctx, pin)) throw CodedException("noModel", "The speech model isn't on this phone", null)
      recorder?.cancel(); recorder = null
      activeStream?.cancel(); activeStream = null
      val handle = Engine.newStream(pin, file(pin), hints)
      val take = Recorder(
        pin = pin,
        onLevel = { level, ms ->
          // ~20 a second, as they come: the waveform wants them all
          sendEvent("onLevel", mapOf("level" to level, "ms" to ms))
        },
        onPiece = { piece -> handle.submitPiece(piece) },
        cpuOnly = ModelPin.encodesOnCpu(pin, gpuEngineUsable),
      )
      try { take.start() } catch (e: SecurityException) {
        throw CodedException("permission", "harns may not use the microphone", e)
      } catch (e: Exception) {
        throw CodedException("mic", e.message ?: "Microphone unavailable", e)
      }
      recorder = take
      activeStream = handle
      Log.i("harns-voice", "dictation start: model=${pin.id} hints=${if (hints.isNullOrBlank()) "none" else "yes"} model_loaded=${Engine.loadedPin == pin}")
      // loads while the person speaks; its Future isn't the answer (Expo can't hand a FutureTask to JS)
      handle.begin()
      Unit
    }

    /** ✓: stops recording and resolves with what the recording's model heard and how long it took (null when cancelled
     * meanwhile). Rejects with code silent (nothing heard), muted (the phone muted the microphone), noModel, npu, memory, load or failed. */
    AsyncFunction("stop") { hints: String?, promise: Promise ->
      val take = recorder ?: run { promise.resolve(null); return@AsyncFunction }
      val stream = activeStream
      stopper.execute {
        take.streamNote?.let { note -> Log.i("harns-voice", "stream: $note") }
        var failedPcm: (() -> FloatArray?)? = null
        var failedMs = 0L
        try {
          when (val got = take.finish()) {
            // ✕ between the recording stopping and the model starting: nothing to give back
            is Take.Speech -> {
              failedPcm = { got.pcm }
              failedMs = got.ms
              val heard = if (take.wasCancelled) null else {
                (stream?.finishSingle(got.pcm, got.ms, hints) ?: Engine.transcribe(take.pin, file(take.pin), got.pcm, hints)).get()
              }
              if (heard != null) runCatching { failedRecordingFile(context).delete() }
              promise.resolve(heard?.let {
                mapOf(
                  "text" to it.text.trim(),
                  "model" to take.pin.id,
                  "audioMs" to got.ms,
                  "ms" to it.ms,
                  "waitMs" to it.waitMs,
                  "fellBack" to it.fellBack,
                  "processor" to it.processor,
                  "fallbackModel" to it.fallbackModel,
                )
              })
            }
            is Take.Streamed -> {
              failedPcm = got.fullPcm
              failedMs = got.ms
              val heard = if (take.wasCancelled) null else stream?.finish(got.tail, got.ms, hints)?.get()
              if (heard != null) runCatching { failedRecordingFile(context).delete() }
              promise.resolve(heard?.let {
                mapOf(
                  "text" to it.text.trim(),
                  "model" to take.pin.id,
                  "audioMs" to got.ms,
                  "ms" to it.ms,
                  "waitMs" to it.waitMs,
                  "fellBack" to it.fellBack,
                  "processor" to it.processor,
                  "fallbackModel" to it.fallbackModel,
                )
              })
            }
            Take.Silent -> { stream?.cancel(); promise.reject(CodedException("silent", "Nothing heard", null)) }
            Take.Muted -> { stream?.cancel(); promise.reject(CodedException("muted", "The phone muted the microphone", null)) }
            Take.Cancelled -> { stream?.cancel(); promise.resolve(null) }
          }
        } catch (e: ExecutionException) {
          val cause = e.cause
          if (cause is EngineError && cause.code == "npu") {
            failedPcm?.invoke()?.let { full ->
              runCatching {
                val wav = failedRecordingFile(context)
                wav.writeBytes(Wav.encodePcm16(full))
                Log.i("harns-voice", "kept failed recording (${failedMs}ms) at ${wav.path}")
              }
            }
          }
          promise.reject(if (cause is EngineError) CodedException(cause.code, cause.message, null) else CodedException("failed", "Transcription failed (${why(cause)})", cause))
        } catch (e: Throwable) {
          promise.reject(CodedException("failed", "Transcription failed (${why(e)})", e))
        } finally {
          main.post { if (recorder === take) { recorder = null; activeStream = null } }
        }
      }
    }

    /** ✕: drops the recording, or stops the transcription under way. */
    Function("cancel") {
      recorder?.cancel(); recorder = null
      activeStream?.cancel(); activeStream = null
      runCatching { Engine.cancel() }
      Unit
    }

    /**
     * A test hook: transcribes a 16 kHz mono WAV file (16-bit PCM or 32-bit float) at [path] through
     * [model] in the same engine, with the same hints. Resolves with the text and timings: ms to transcribe (after the model was
     * loaded), loadMs (the model's last load) and the audio's length.
     */
    AsyncFunction("transcribeFile") { model: String, path: String, hints: String?, promise: Promise ->
      stopper.execute {
        try {
          val pin = pin(model)
          val pcm = Wav.samples(File(path).readBytes())
          Engine.prepare(pin, file(pin)).get() // loaded first, so ms is the transcription alone
          val heard = Engine.transcribe(pin, file(pin), pcm, hints).get()
          promise.resolve(mapOf("text" to heard?.text?.trim(), "ms" to (heard?.ms ?: 0L), "loadMs" to Engine.loadMs,
            "audioMs" to pcm.size * 1000L / RATE))
        } catch (e: ExecutionException) {
          val cause = e.cause
          promise.reject(if (cause is EngineError) CodedException(cause.code, cause.message, null) else CodedException("failed", "Transcription failed (${why(cause)})", cause))
        } catch (e: Throwable) {
          promise.reject(CodedException("file", e.message ?: "Couldn't read $path", e))
        }
      }
    }
  }

  /** [pin]'s download for Settings; NPU models combine their encoder and backing decoder GGUF (Shown.npu). */
  private fun describe(pin: ModelPin): Map<String, Any?> {
    val shown = pin.decoderPin?.let { Shown.npu(shown(pin), shown(it), npuSupported, includeDecoderAlways = pin.ownsDecoder, decoderId = if (pin.ownsDecoder) null else it.id) } ?: shown(pin)
    if (pin == ModelPin.cohere2bNpu && npuSupported && shown.status == "ready") {
      val ctx = appContext.reactContext
      when (val prep = coherePrep) {
        is CoherePrep.Running -> return mapOf(
          "model" to pin.id, "status" to "preparing", "percent" to prep.percent, "problem" to null,
          "detail" to null, "needs" to null, "bytes" to shown.bytes, "size" to shown.size,
        )
        is CoherePrep.Failed -> return mapOf(
          "model" to pin.id, "status" to "failed", "percent" to 0, "problem" to "compile",
          "detail" to prep.detail, "needs" to null, "bytes" to shown.bytes, "size" to shown.size,
        )
        CoherePrep.Idle -> if (ctx != null && !cohereCacheReady(ctx)) return mapOf(
          "model" to pin.id, "status" to "paused", "percent" to 0, "problem" to null,
          "detail" to "Not prepared for this phone yet", "needs" to null, "bytes" to shown.bytes, "size" to shown.size,
        )
      }
    }
    // a running download says its own percent; the rest from the bytes on the phone
    val percent = (store(pin).state as? ModelStore.State.Loading)?.takeIf { pin.encoder == null }?.percent ?: shown.percent
    return mapOf("model" to pin.id, "status" to shown.status, "percent" to percent, "problem" to shown.problem, "detail" to null, "needs" to shown.needs, "bytes" to shown.bytes, "size" to shown.size)
  }

  private fun shown(pin: ModelPin): Shown {
    val bytes = appContext.reactContext?.let { store(pin).bytes(it) } ?: 0L
    val status = when (val state = store(pin).state) {
      ModelStore.State.Ready -> "ready"
      is ModelStore.State.Loading -> "downloading"
      ModelStore.State.WaitingForWifi -> "waiting"
      is ModelStore.State.Failed -> return Shown("failed", state.problem.name.lowercase(), bytes, pin.size)
      // a pin update keeps big shared files on disk without faking a paused download; a partial download offers Resume
      ModelStore.State.Absent -> when {
        appContext.reactContext?.let { store(pin).isPendingUpdate(it) } == true -> "update"
        bytes > 0 -> "paused"
        else -> "absent"
      }
    }
    return Shown(status, null, bytes, pin.size)
  }
}

/** What went wrong, short, for the error line: the innermost cause's kind and message (e.g. a library that didn't load). */
internal fun why(e: Throwable?): String {
  var c = e ?: return "unknown"
  while (c.cause != null && c.cause !== c) c = c.cause!!
  return listOfNotNull(c.javaClass.simpleName, c.message?.take(120)).joinToString(": ")
}
