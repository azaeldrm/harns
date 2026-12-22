package dev.azaeldrm.harns.keys

import android.content.ClipboardManager
import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.view.InputDevice
import android.view.KeyEvent
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.widget.EditText
import dev.azaeldrm.harns.keys.core.BackSwipe
import dev.azaeldrm.harns.keys.core.Binding
import dev.azaeldrm.harns.keys.core.LoneTap
import dev.azaeldrm.harns.keys.core.bindingFor
import dev.azaeldrm.harns.keys.core.chordOf
import dev.azaeldrm.harns.keys.core.leavesText
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Whether a press is a real keyboard's, not one an on-screen keyboard makes up. */
private fun KeyEvent.isHardware() = device?.isVirtual == false && flags and KeyEvent.FLAG_SOFT_KEYBOARD == 0

/** Whether something under this point of the window can scroll its content to the right (seen through any transform). */
private fun scrolls(v: View, x: Int, y: Int): Boolean {
  val seen = Rect()
  if (!v.isShown || !v.getGlobalVisibleRect(seen) || !seen.contains(x, y)) return false
  if (v.canScrollHorizontally(-1)) return true
  return v is ViewGroup && (0 until v.childCount).any { scrolls(v.getChildAt(it), x, y) }
}

/**
 * Tells a touchpad's two-finger swipe in one window's events. Android sends two fingers moving on a touchpad as a touch
 * that follows them (a mouse's, by a finger, with no button down); a keyboard cover it takes for a mouse sends sideways
 * scroll steps instead, negative to the right. Android's own Back on a touchpad is three fingers, which it keeps.
 */
class SwipeWatch(private val root: () -> View?, private val onSwipe: () -> Unit) {
  private val swipe = BackSwipe()
  private var following = false
  private var fired = false
  private var fromX = 0f
  private var fromY = 0f

  /** Passes the touch on to `next`; once it's a swipe, the views are told it was cancelled and see no more of it. */
  fun touch(e: MotionEvent, next: (MotionEvent) -> Boolean): Boolean {
    if (e.actionMasked == MotionEvent.ACTION_DOWN) {
      fired = false
      following = isTwoFingers(e)
      if (following) { fromX = e.x; fromY = e.y; swipe.begin(busyAt(e)) }
    }
    if (fired) return true
    val density = root()?.resources?.displayMetrics?.density ?: 1f
    if (following && e.actionMasked == MotionEvent.ACTION_MOVE && swipe.moved((e.x - fromX) / density, (e.y - fromY) / density)) {
      fired = true
      val cancel = MotionEvent.obtain(e).apply { action = MotionEvent.ACTION_CANCEL }
      next(cancel)
      cancel.recycle()
      onSwipe()
      return true
    }
    return next(e)
  }

  /** A scroll step; true when it completes a swipe. */
  fun scroll(e: MotionEvent): Boolean {
    if (e.actionMasked != MotionEvent.ACTION_SCROLL || !e.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return false
    val across = e.getAxisValue(MotionEvent.AXIS_HSCROLL)
    val down = e.getAxisValue(MotionEvent.AXIS_VSCROLL)
    if (!swipe.scrolled(-across * STEP, down * STEP, e.eventTime) { busyAt(e) }) return false
    onSwipe()
    return true
  }

  private fun isTwoFingers(e: MotionEvent) = e.isFromSource(InputDevice.SOURCE_MOUSE) && e.buttonState == 0 && e.getToolType(0) == MotionEvent.TOOL_TYPE_FINGER &&
    (Build.VERSION.SDK_INT < 34 || e.classification == MotionEvent.CLASSIFICATION_TWO_FINGER_SWIPE)

  private fun busyAt(e: MotionEvent) = root()?.let { scrolls(it, e.x.toInt(), e.y.toInt()) } ?: false

  private companion object {
    /** How far Android scrolls for one step, in dp. */
    const val STEP = 64f
  }
}

/** A key's name in the shortcut table, or null for one no shortcut uses. */
private fun nameOf(code: Int): String? = when (code) {
  KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> "enter"
  KeyEvent.KEYCODE_ESCAPE -> "escape"
  KeyEvent.KEYCODE_TAB -> "tab"
  KeyEvent.KEYCODE_SPACE -> "space"
  KeyEvent.KEYCODE_DPAD_UP -> "up"
  KeyEvent.KEYCODE_DPAD_DOWN -> "down"
  KeyEvent.KEYCODE_DPAD_LEFT -> "left"
  KeyEvent.KEYCODE_DPAD_RIGHT -> "right"
  in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z -> ('a' + (code - KeyEvent.KEYCODE_A)).toString()
  else -> null
}

/** What JS asked for: the shortcut table, and which of its needs are met now. */
interface Wanted {
  val bindings: List<Binding>
  val taking: Set<String>
}

/** The activity's window: its keys and touchpad swipes come here first, and go on to `inner` unless harns takes them. */
class WindowWatch(private val window: Window, private val inner: Window.Callback, private val wanted: Wanted, private val emit: (String) -> Unit) : Window.Callback by inner {
  private val swipes = SwipeWatch({ window.peekDecorView() }) { emit("swipe") }
  /** The keys taken and still down, each with what to tell when it's let go. */
  private val down = HashMap<Int, String?>()

  private val rightCtrl = LoneTap()

  override fun dispatchKeyEvent(e: KeyEvent): Boolean {
    if (e.keyCode == KeyEvent.KEYCODE_CTRL_RIGHT) return tapped(e)
    if (e.action == KeyEvent.ACTION_DOWN) rightCtrl.other()
    if (e.keyCode in down) {
      if (e.action == KeyEvent.ACTION_UP) down.remove(e.keyCode)?.let(emit)
      if (e.action == KeyEvent.ACTION_UP || e.repeatCount > 0) return true
    }
    val name = nameOf(e.keyCode)
    if (e.action != KeyEvent.ACTION_DOWN || name == null || e.isMetaPressed || e.isFunctionPressed || e.isSymPressed) return inner.dispatchKeyEvent(e)
    val chord = chordOf(name, e.isCtrlPressed, e.isAltPressed, e.isShiftPressed)
    val binding = find(chord, e)
    if (binding == null) {
      val focus = window.currentFocus
      if (e.isHardware() && focus is EditText && BOX in wanted.taking && leavesText(chord, focus.selectionStart, focus.selectionEnd, focus.length())) return true
      return inner.dispatchKeyEvent(e)
    }
    down[e.keyCode] = binding.up
    emit(binding.key)
    return true
  }

  private fun find(chord: String, e: KeyEvent): Binding? {
    val focus = window.currentFocus
    val taking = wanted.taking
    // the one view that takes typing without being a text field
    val terminal = focus != null && focus !is EditText && focus.onCheckIsTextEditor()
    return bindingFor(chord, e.isHardware(), wanted.bindings, if (focus is EditText) taking else taking - BOX, terminal) { holdsImage() }
  }

  /** The right Ctrl: the views get it as ever, for what it's held with, and a tap of it alone is a shortcut too. */
  private fun tapped(e: KeyEvent): Boolean {
    val others = KeyEvent.META_CTRL_LEFT_ON or KeyEvent.META_ALT_ON or KeyEvent.META_SHIFT_ON or KeyEvent.META_META_ON
    if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) rightCtrl.down(e.eventTime, alone = e.metaState and others == 0)
    else if (e.action == KeyEvent.ACTION_UP && rightCtrl.up(e.eventTime) && !e.isCanceled) find(RIGHT_CTRL, e)?.let { emit(it.key) }
    return inner.dispatchKeyEvent(e)
  }

  /** A key still down as the window loses the focus is let go somewhere else, and never heard of here. */
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    if (!hasFocus) {
      rightCtrl.other()
      val ups = down.values.filterNotNull()
      down.clear()
      ups.forEach(emit)
    }
    inner.onWindowFocusChanged(hasFocus)
  }

  /** Read from the clipboard's description, which Android doesn't announce as it does reading what's in it. */
  private fun holdsImage(): Boolean {
    val d = window.context.getSystemService(ClipboardManager::class.java)?.primaryClipDescription ?: return false
    return d.hasMimeType("image/*") && !d.hasMimeType("text/*")
  }

  override fun dispatchTouchEvent(e: MotionEvent): Boolean {
    rightCtrl.other()
    return swipes.touch(e) { inner.dispatchTouchEvent(it) }
  }
  override fun dispatchGenericMotionEvent(e: MotionEvent): Boolean {
    if (e.actionMasked == MotionEvent.ACTION_SCROLL) rightCtrl.other()
    return swipes.scroll(e) || inner.dispatchGenericMotionEvent(e)
  }

  // `by inner` leaves out an interface's default methods, which would then do nothing
  override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) = inner.onProvideKeyboardShortcuts(data, menu, deviceId)
  override fun onPointerCaptureChanged(hasCapture: Boolean) = inner.onPointerCaptureChanged(hasCapture)

  private companion object {
    /** The need that means the message box has the focus: a view JS says so of may have lost it since. */
    const val BOX = "box"
    const val RIGHT_CTRL = "right-ctrl"
  }
}

/** A Modal's content: it has its own window, so the swipe is told here, and closes it as Back would. */
class SwipeToCloseView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val swipes = SwipeWatch({ this }) {
    for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) rootView.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_BACK))
  }
  override fun dispatchTouchEvent(e: MotionEvent) = swipes.touch(e) { super.dispatchTouchEvent(it) }
  override fun dispatchGenericMotionEvent(e: MotionEvent) = swipes.scroll(e) || super.dispatchGenericMotionEvent(e)
}
