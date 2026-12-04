package dev.azaeldrm.harns.voice

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.speech.RecognizerIntent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Speech to text by the phone's speech app, with Android's standard speech request (RecognizerIntent). Hex answers it
 * with its own voice bar over harns when its Labs › Keyboard › "Answer apps' speech requests" is on, so the request goes
 * to Hex by name first (its release or its Preview build, a separate app); otherwise to whatever answers (usually
 * Google's). harns records nothing itself.
 */
class HarnsVoiceModule : Module() {
  private var waiting: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("HarnsVoice")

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
