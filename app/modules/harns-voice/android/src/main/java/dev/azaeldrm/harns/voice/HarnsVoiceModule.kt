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
 * CPU-only phone's choice) or Whisper with its encoder on the NPU (Snapdragon 8 Gen 3 phones only), turns it into text
 * (Engine, transcribe.cpp), once the person has downloaded it (ModelStore). Each call names its model (ModelPin.id).
 * Nothing leaves the phone.
 */
class HarnsVoiceModule : Module() {
  private val stores = ModelPin.all.associateWith { ModelStore(it) }
  private var recorder: Recorder? = null
  private var activeStream: Engine.StreamHandle? = null
  private val main = Handler(Looper.getMainLooper())
  // waits for a recording to stop (Recorder.finish blocks) off the JS thread
  private val stopper = Executors.newSingleThreadExecutor { Thread(it, "harns stop") }

  private val context get() = appContext.reactContext ?: throw CodedException("noContext", "harns isn't running", null)
  private fun pin(id: String) = ModelPin.named(id) ?: throw CodedException("noModel", "harns has no speech model called $id", null)
  private fun store(pin: ModelPin) = stores.getValue(pin)
  /** The GGUF file a model reads: Whisper's for Whisper on the NPU (its decoder), whose encoder comes as Engine.npuFiles. */
  private fun file(pin: ModelPin): () -> File? = { store(if (pin.encoder != null) ModelPin.whisper else pin).verified(context) }
  /** Whether Whisper on the NPU runs on this phone (ModelPin.npuSupported). */
  private val npuSupported by lazy { ModelPin.npuSupported(Build.SUPPORTED_ABIS.toList(), Build.SOC_MODEL, Build.BOARD) }
  /** Whether this phone can load the GPU engine: an Adreno/Intel GPU, or an NPU-capable Snapdragon (Whisper on the NPU
   * needs the GPU library); false on a Mali phone. */
  private val gpuEngineUsable by lazy { ModelPin.gpuEngineUsable(Build.SOC_MANUFACTURER, npuSupported) }
  /** Whether [pin] has every file it reads on the phone (not yet checked). */
  private fun installed(ctx: Context, pin: ModelPin) = store(pin).installed(ctx) != null &&
    (pin.encoder == null || npuSupported && store(ModelPin.whisper).installed(ctx) != null)

  override fun definition() = ModuleDefinition {
    Name("HarnsVoice")

    Events("onLevel", "onDownload")

    OnCreate {
      // compiled GPU kernels survive app runs (the first load compiles them; later ones read them back)
      appContext.reactContext?.let { ctx ->
        Engine.kernelCache = File(ctx.cacheDir, "opencl-kernels")
        val app = ctx.applicationContext
        Engine.npuFiles = { store(ModelPin.whisperNpu).verified(app)?.let { NpuFiles(it.path, app.applicationInfo.nativeLibraryDir) } }
      }
      stores.forEach { (pin, store) ->
        store.onChange = {
          main.post {
            if (pin.encoder == null) sendEvent("onDownload", describe(pin))
            // Whisper on the NPU shows its encoder and Whisper's file as one download
            if (pin.encoder != null || pin == ModelPin.whisper) sendEvent("onDownload", describe(ModelPin.whisperNpu))
          }
        }
      }
      // model files and encoder folders dictation can't read (earlier pins, removed models like Cohere nano, the voice
      // benchmark's) go, off the JS thread
      appContext.reactContext?.applicationContext?.noBackupFilesDir?.let { dir ->
        stopper.execute { ModelPin.leftovers(dir.list()?.toList().orEmpty()).forEach { File(dir, it).deleteRecursively() } }
      }
    }

    OnDestroy { recorder?.cancel(); recorder = null; activeStream?.cancel(); activeStream = null; runCatching { Engine.cancel() } }

    /** Whether this phone has the NPU Whisper on the NPU is built for. */
    Function("npuSupported") { npuSupported }

    /** Whether Whisper can run on this phone's GPU (ggml's Adreno or Intel kernels); false on a Mali phone, whose
     * dictation loads the CPU engine directly. */
    Function("gpuSupported") { gpuEngineUsable }

    /** A model's state for Settings: status, percent, bytes on the phone and the full size. */
    Function("modelState") { model: String ->
      val pin = pin(model)
      store(pin).refresh(context)
      if (pin.encoder != null) store(ModelPin.whisper).refresh(context)
      describe(pin)
    }

    /** Starts (or resumes) the download; with mobileData, on mobile data too. Progress comes as onDownload. Whisper on
     * the NPU downloads its encoder and, when it isn't on the phone, Whisper's file, side by side. */
    Function("downloadModel") { model: String, mobileData: Boolean? ->
      val pin = pin(model)
      if (pin.encoder != null) {
        if (!npuSupported) return@Function
        store(ModelPin.whisper).download(context, mobileData == true)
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

    /** Deletes a model's file or partial download (Whisper on the NPU's: its encoder; Whisper's file stays); a
     * dictation using another model carries on. */
    AsyncFunction("deleteModel") { model: String ->
      val pin = pin(model)
      // Whisper on the NPU reads Whisper's file too
      val users = if (pin == ModelPin.whisper) listOf(pin, ModelPin.whisperNpu) else listOf(pin)
      if (recorder?.pin in users || Engine.loadedPin in users) {
        recorder?.cancel(); recorder = null
        activeStream?.cancel(); activeStream = null
        Engine.cancel()
      }
      Engine.unload(*users.toTypedArray()).get()
      store(pin).delete(context)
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
        cpuOnly = !pin.gpu || !gpuEngineUsable,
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
     * meanwhile). Rejects with code silent (nothing heard), muted (the phone muted the microphone), noModel, memory, load or failed. */
    AsyncFunction("stop") { hints: String?, promise: Promise ->
      val take = recorder ?: run { promise.resolve(null); return@AsyncFunction }
      val stream = activeStream
      stopper.execute {
        take.streamNote?.let { note -> Log.i("harns-voice", "stream: $note") }
        try {
          when (val got = take.finish()) {
            // ✕ between the recording stopping and the model starting: nothing to give back
            is Take.Speech -> {
              val heard = if (take.wasCancelled) null else {
                (stream?.finishSingle(got.pcm, got.ms, hints) ?: Engine.transcribe(take.pin, file(take.pin), got.pcm, hints)).get()
              }
              promise.resolve(heard?.let {
                mapOf("text" to it.text.trim(), "model" to take.pin.id, "audioMs" to got.ms, "ms" to it.ms, "waitMs" to it.waitMs, "fellBack" to it.fellBack, "processor" to it.processor)
              })
            }
            is Take.Streamed -> {
              val heard = if (take.wasCancelled) null else stream?.finish(got.tail, got.ms, hints)?.get()
              promise.resolve(heard?.let {
                mapOf("text" to it.text.trim(), "model" to take.pin.id, "audioMs" to got.ms, "ms" to it.ms, "waitMs" to it.waitMs, "fellBack" to it.fellBack, "processor" to it.processor)
              })
            }
            Take.Silent -> { stream?.cancel(); promise.reject(CodedException("silent", "Nothing heard", null)) }
            Take.Muted -> { stream?.cancel(); promise.reject(CodedException("muted", "The phone muted the microphone", null)) }
            Take.Cancelled -> { stream?.cancel(); promise.resolve(null) }
          }
        } catch (e: ExecutionException) {
          val cause = e.cause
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

  /** [pin]'s download for Settings; Whisper on the NPU's combines its encoder's and Whisper's (Shown.npu). */
  private fun describe(pin: ModelPin): Map<String, Any?> {
    val shown = if (pin.encoder != null) Shown.npu(shown(pin), shown(ModelPin.whisper), npuSupported, decoderId = ModelPin.whisper.id) else shown(pin)
    // a running download says its own percent; the rest from the bytes on the phone
    val percent = (store(pin).state as? ModelStore.State.Loading)?.takeIf { pin.encoder == null }?.percent ?: shown.percent
    return mapOf("model" to pin.id, "status" to shown.status, "percent" to percent, "problem" to shown.problem, "needs" to shown.needs, "bytes" to shown.bytes, "size" to shown.size)
  }

  private fun shown(pin: ModelPin): Shown {
    val bytes = appContext.reactContext?.let { store(pin).bytes(it) } ?: 0L
    val status = when (val state = store(pin).state) {
      ModelStore.State.Ready -> "ready"
      is ModelStore.State.Loading -> "downloading"
      ModelStore.State.WaitingForWifi -> "waiting"
      is ModelStore.State.Failed -> return Shown("failed", state.problem.name.lowercase(), bytes, pin.size)
      // a partial file from an earlier run: Settings offers to resume it
      ModelStore.State.Absent -> if (bytes > 0) "paused" else "absent"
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
