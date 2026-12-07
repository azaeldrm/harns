package dev.azaeldrm.harns.voice

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
 *  - On this phone: harns records (Recorder) and Whisper large-v3-turbo turns it into text (Engine, transcribe.cpp),
 *    once the person has downloaded the model (ModelStore). Nothing leaves the phone.
 *  - By the phone's speech app, with Android's standard speech request (RecognizerIntent). Hex answers it with its own
 *    voice bar over harns when its Labs › Keyboard › "Answer apps' speech requests" is on, so the request goes to Hex
 *    by name first (its release or its Preview build, a separate app); otherwise to whatever answers (usually Google's).
 */
class HarnsVoiceModule : Module() {
  private var waiting: Promise? = null
  private val store = ModelStore(ModelPin.turbo)
  private var recorder: Recorder? = null
  private val main = Handler(Looper.getMainLooper())
  // waits for a recording to stop (Recorder.finish blocks) off the JS thread
  private val stopper = Executors.newSingleThreadExecutor { Thread(it, "harns stop") }

  private val context get() = appContext.reactContext ?: throw CodedException("noContext", "harns isn't running", null)
  private fun model() = store.verified(context)

  override fun definition() = ModuleDefinition {
    Name("HarnsVoice")

    Events("onLevel", "onDownload")

    OnCreate {
      // compiled GPU kernels survive app runs (the first load compiles them; later ones read them back)
      appContext.reactContext?.let { Engine.kernelCache = File(it.cacheDir, "opencl-kernels") }
      store.onChange = { state -> main.post { sendEvent("onDownload", describe(state)) } }
      // model files dictation no longer reads (an earlier pin's, the voice benchmark's) go, off the JS thread
      appContext.reactContext?.applicationContext?.noBackupFilesDir?.let { dir ->
        stopper.execute { ModelPin.leftovers(dir.list()?.toList().orEmpty(), ModelPin.turbo).forEach { File(dir, it).delete() } }
      }
    }

    OnDestroy { recorder?.cancel(); recorder = null; runCatching { Engine.cancel() } }

    /** The model's state for Settings: status, percent, bytes on the phone and the full size. */
    Function("modelState") {
      store.refresh(context)
      describe(store.state)
    }

    /** Starts (or resumes) the download; with mobileData, on mobile data too. Progress comes as onDownload. */
    Function("downloadModel") { mobileData: Boolean? ->
      store.download(context, mobileData == true)
    }

    AsyncFunction("deleteModel") {
      recorder?.cancel(); recorder = null
      Engine.cancel()
      Engine.unload().get()
      store.delete(context)
    }

    /** Opens the microphone and starts recording; the model loads meanwhile. Rejects with code permission, noModel
     * or mic. */
    AsyncFunction("start") {
      val ctx = context
      if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
        throw CodedException("permission", "harns may not use the microphone", null)
      store.refresh(ctx)
      if (store.installed(ctx) == null) throw CodedException("noModel", "The speech model isn't on this phone", null)
      recorder?.cancel()
      val take = Recorder { level, ms ->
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
      Engine.prepare(::model)
      Unit
    }

    /** ✓: stops recording and resolves with the text Whisper heard (null when cancelled meanwhile). Rejects with code
     * silent (nothing heard), muted (the phone muted the microphone), noModel, memory, load or failed. */
    AsyncFunction("stop") { hints: String?, promise: Promise ->
      val take = recorder ?: run { promise.resolve(null); return@AsyncFunction }
      stopper.execute {
        try {
          when (val got = take.finish()) {
            // ✕ between the recording stopping and Whisper starting: nothing to give back
            is Take.Speech -> promise.resolve(if (take.wasCancelled) null else Engine.transcribe(::model, got.pcm, hints).get()?.trim())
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
     * the same engine, with the same hints. Resolves with the text and timings: ms to transcribe (after the model was
     * loaded), loadMs (the model's load, once per run of the app) and the audio's length.
     */
    AsyncFunction("transcribeFile") { path: String, hints: String?, promise: Promise ->
      stopper.execute {
        try {
          val pcm = Wav.samples(File(path).readBytes())
          Engine.prepare(::model).get() // loaded first, so ms is the transcription alone
          val started = SystemClock.elapsedRealtime()
          val text = Engine.transcribe(::model, pcm, hints).get()
          promise.resolve(mapOf("text" to text?.trim(), "ms" to (SystemClock.elapsedRealtime() - started), "loadMs" to Engine.loadMs,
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

  private fun describe(state: ModelStore.State): Map<String, Any?> {
    val ctx = appContext.reactContext
    val bytes = ctx?.let { store.bytes(it) } ?: 0L
    val (status, percent, problem) = when (state) {
      ModelStore.State.Ready -> Triple("ready", 100, null)
      is ModelStore.State.Loading -> Triple("downloading", state.percent, null)
      ModelStore.State.WaitingForWifi -> Triple("waiting", ModelPin.turbo.percent(bytes), null)
      is ModelStore.State.Failed -> Triple("failed", ModelPin.turbo.percent(bytes), state.problem.name.lowercase())
      // a partial file from an earlier run: Settings offers to resume it
      ModelStore.State.Absent -> Triple(if (bytes > 0) "paused" else "absent", ModelPin.turbo.percent(bytes), null)
    }
    return mapOf("status" to status, "percent" to percent, "problem" to problem, "bytes" to bytes, "size" to ModelPin.turbo.size)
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
