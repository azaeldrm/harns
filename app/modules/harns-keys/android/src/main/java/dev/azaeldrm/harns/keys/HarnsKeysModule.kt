package dev.azaeldrm.harns.keys

import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.view.Window
import dev.azaeldrm.harns.keys.core.Binding
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap

/** A hardware keyboard's shortcuts and a touchpad's two-finger swipe, handed to src/services/keys.ts. */
class HarnsKeysModule : Module(), Wanted {
  @Volatile private var started = false
  override val taking: MutableSet<String> = ConcurrentHashMap.newKeySet()
  @Volatile override var bindings: List<Binding> = emptyList()
    private set
  /** The window already watched: a new activity has a new one. */
  private var watched: WeakReference<Window>? = null

  private var had = false
  private val changes = object : ComponentCallbacks {
    override fun onConfigurationChanged(c: Configuration) {
      val has = hasKeyboard(c)
      if (has && !had) sendEvent("onKeyboard", emptyMap<String, Any>())
      had = has
    }
    @Deprecated("Deprecated in Java") override fun onLowMemory() {}
  }

  private fun hasKeyboard(c: Configuration?) = c?.keyboard == Configuration.KEYBOARD_QWERTY && c.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_NO

  override fun definition() = ModuleDefinition {
    Name("HarnsKeys")
    Events("onKey", "onKeyboard")

    Function("start") { table: List<Map<String, Any?>> ->
      bindings = table.map {
        Binding(it["chord"] as String, it["key"] as String, it["up"] as? String, (it["needs"] as? List<*>).orEmpty().map(Any?::toString).toSet(), it["terminal"] == true, it["image"] == true)
      }
      started = true
      watch()
    }
    Function("take") { what: String, on: Boolean ->
      if (on) taking.add(what) else taking.remove(what)
      Unit
    }
    Function("hasKeyboard") { hasKeyboard((appContext.currentActivity ?: appContext.reactContext)?.resources?.configuration) }
    Function("back") {
      val activity = appContext.currentActivity
      @Suppress("DEPRECATION")
      activity?.runOnUiThread { activity.onBackPressed() }
    }

    OnActivityEntersForeground { watch() }
    OnCreate { appContext.reactContext?.applicationContext?.let { had = hasKeyboard(it.resources.configuration); it.registerComponentCallbacks(changes) } }
    OnDestroy { started = false; appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(changes) }

    View(SwipeToCloseView::class) {}
  }

  private fun watch() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      val window = activity.window
      val inner = window?.callback
      if (!started || inner == null || watched?.get() === window) return@runOnUiThread
      watched = WeakReference(window)
      window.callback = WindowWatch(window, inner, this@HarnsKeysModule) { if (started) sendEvent("onKey", mapOf("key" to it)) }
    }
  }
}
