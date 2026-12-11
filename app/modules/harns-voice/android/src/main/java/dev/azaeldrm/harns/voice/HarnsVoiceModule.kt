package dev.azaeldrm.harns.voice

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors

/**
 * Speech to text, two ways:
 *  - On this phone: harns records (Recorder) and the chosen model, Whisper large-v3-turbo, Whisper with its encoder on
 *    the NPU (Snapdragon 8 Gen 3 phones only) or Cohere Transcribe 2.0-nano, turns it into text (Engine, transcribe.cpp),
 *    once the person has downloaded it (ModelStore). All can be on the phone; each call names its model (ModelPin.id).
 *    Nothing leaves the phone.
 *  - By the phone's speech app, with Android's standard speech request (RecognizerIntent). Hex answers it with its own
 *    voice bar over harns when its Labs › Keyboard › "Answer apps' speech requests" is on, so the request goes to Hex
 *    by name first (its release or its Preview build, a separate app); otherwise to whatever answers (usually Google's).
 */
class HarnsVoiceModule : Module() {
  private var waiting: Promise? = null
  private val stores = ModelPin.all.associateWith { ModelStore(it) }
  private var recorder: Recorder? = null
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
      // model files and encoder folders dictation can't read (an earlier pin's, the voice benchmark's) go, off the JS thread
      appContext.reactContext?.applicationContext?.noBackupFilesDir?.let { dir ->
        stopper.execute { ModelPin.leftovers(dir.list()?.toList().orEmpty()).forEach { File(dir, it).deleteRecursively() } }
      }
    }

    OnDestroy { recorder?.cancel(); recorder = null; runCatching { Engine.cancel() } }

    /** Whether this phone has the NPU Whisper on the NPU is built for. */
    Function("npuSupported") { npuSupported }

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
      if (recorder?.pin in users) { recorder?.cancel(); recorder = null; Engine.cancel() }
      Engine.unload(*users.toTypedArray()).get()
      store(pin).delete(context)
    }

    /** Opens the microphone and starts recording for [model], which loads meanwhile. Rejects with code permission, noModel
     * or mic. */
    AsyncFunction("start") { model: String ->
      val ctx = context
      val pin = pin(model)
      if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
        throw CodedException("permission", "harns may not use the microphone", null)
      store(pin).refresh(ctx)
      if (!installed(ctx, pin)) throw CodedException("noModel", "The speech model isn't on this phone", null)
      recorder?.cancel()
      val take = Recorder(pin) { level, ms ->
        // ~20 a second, as they come: the waveform wants them all
        sendEvent("onLevel", mapOf("level" to level, "ms" to ms))
      }
      try { take.start() } catch (e: SecurityException) {
        throw CodedException("permission", "harns may not use the microphone", e)
      } catch (e: Exception) {
        throw CodedException("mic", e.message ?: "Microphone unavailable", e)
      }
      recorder = take
      // loads while the person speaks; its Future isn't the answer (Expo can't hand a FutureTask to JS)
      Engine.prepare(pin, file(pin))
      Unit
    }

    /** ✓: stops recording and resolves with what the recording's model heard and how long it took (null when cancelled
     * meanwhile). Rejects with code silent (nothing heard), muted (the phone muted the microphone), noModel, memory, load or failed. */
    AsyncFunction("stop") { hints: String?, promise: Promise ->
      val take = recorder ?: run { promise.resolve(null); return@AsyncFunction }
      stopper.execute {
        try {
          when (val got = take.finish()) {
            // ✕ between the recording stopping and the model starting: nothing to give back
            is Take.Speech -> promise.resolve(if (take.wasCancelled) null else Engine.transcribe(take.pin, file(take.pin), got.pcm, hints).get()?.let {
              mapOf("text" to it.text.trim(), "model" to take.pin.id, "audioMs" to got.ms, "ms" to it.ms, "waitMs" to it.waitMs, "fellBack" to it.fellBack)
            })
            Take.Silent -> promise.reject(CodedException("silent", "Nothing heard", null))
            Take.Muted -> promise.reject(CodedException("muted", "The phone muted the microphone", null))
            Take.Cancelled -> promise.resolve(null)
          }
        } catch (e: ExecutionException) {
          val cause = e.cause
          promise.reject(if (cause is EngineError) CodedException(cause.code, cause.message, null) else CodedException("failed", "Transcription failed (${why(cause)})", cause))
        } catch (e: Throwable) {
          promise.reject(CodedException("failed", "Transcription failed (${why(e)})", e))
        } finally {
          main.post { if (recorder === take) recorder = null }
        }
      }
    }

    /** ✕: drops the recording, or stops the transcription under way. */
    Function("cancel") {
      recorder?.cancel(); recorder = null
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

    Function("answerer") {
      val ctx = appContext.reactContext ?: return@Function null
      when {
        hex(ctx) != null -> "hex"
        answers(ctx, request()) -> "other"
        else -> null
      }
    }

    AsyncFunction("listen") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) { promise.reject("noActivity", "harns isn't on screen", null); return@AsyncFunction }
      if (waiting != null) { promise.reject("busy", "Already listening", null); return@AsyncFunction }
      val hex = hex(activity)
      val target = when {
        hex != null -> hex
        answers(activity, request()) -> request()
        else -> { promise.reject("none", "No speech app on this phone", null); return@AsyncFunction }
      }
      waiting = promise
      try {
        activity.startActivityForResult(target, REQUEST)
      } catch (e: ActivityNotFoundException) {
        waiting = null
        promise.reject("none", "No speech app on this phone", e)
      }
    }

    OnActivityResult { _, result ->
      if (result.requestCode != REQUEST) return@OnActivityResult
      val promise = waiting ?: return@OnActivityResult
      waiting = null
      val said = if (result.resultCode == Activity.RESULT_OK)
        result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull { it.isNotBlank() } else null
      promise.resolve(said)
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

  private fun request() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)

  private fun answers(ctx: Context, intent: Intent) = intent.resolveActivity(ctx.packageManager) != null

  /** The request addressed to the Hex that answers it here, or null when none does. */
  private fun hex(ctx: Context) = HEX.map { request().setPackage(it) }.firstOrNull { answers(ctx, it) }

  companion object {
    /** Hex's release and its Preview build (the Android one today), which installs as its own app. */
    val HEX = listOf("ly.anoma.hex", "ly.anoma.hex.preview")
    const val REQUEST = 0x4856 // "HV"
  }
}

/** What went wrong, short, for the error line: the innermost cause's kind and message (e.g. a library that didn't load). */
internal fun why(e: Throwable?): String {
  var c = e ?: return "unknown"
  while (c.cause != null && c.cause !== c) c = c.cause!!
  return listOfNotNull(c.javaClass.simpleName, c.message?.take(120)).joinToString(": ")
}
