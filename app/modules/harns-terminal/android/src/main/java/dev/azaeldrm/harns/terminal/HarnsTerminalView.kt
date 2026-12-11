package dev.azaeldrm.harns.terminal

import android.content.Context
import android.graphics.Typeface
import android.util.TypedValue
import com.facebook.react.common.assets.ReactFontManager
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.inputmethod.InputMethodManager
import com.termux.terminal.TerminalColors
import com.termux.terminal.TerminalSession
import com.termux.terminal.TerminalSessionClient
import com.termux.view.TerminalView
import com.termux.view.TerminalViewClient
import dev.azaeldrm.harns.terminal.zoom.pinchStep
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Base64
import java.util.Properties
import kotlin.math.roundToInt

/** The text size (sp) until the fontSize prop arrives. */
private const val DEFAULT_SP = 12

/**
 * A native terminal (Termux's terminal-view and emulator) showing a remote terminal: bytes from hc's attach stream come
 * in through feed(); what the person types (keyboard, IME, key bar via JS) goes out as onInput, size changes as onResize,
 * and a pinch's new text size as onFontSize.
 */
class HarnsTerminalView(context: Context, appContext: AppContext) : ExpoView(context, appContext), TerminalViewClient, TerminalSessionClient {
  private val onInput by EventDispatcher()
  private val onResize by EventDispatcher()
  private val onFontSize by EventDispatcher()
  private val terminal = TerminalView(context, null)
  private val session = TerminalSession(4000, this, object : TerminalSession.RemoteIO {
    override fun send(data: ByteArray) = onInput(mapOf("data" to Base64.getEncoder().encodeToString(data)))
    override fun resize(columns: Int, rows: Int) = onResize(mapOf("cols" to columns, "rows" to rows))
  })
  private var fontSp = 0

  /** The sizes (sp) a pinch moves between, from JS; until they arrive a pinch changes nothing. */
  var minFontSize = DEFAULT_SP
  var maxFontSize = DEFAULT_SP

  init {
    terminal.setTerminalViewClient(this)
    setFontSize(DEFAULT_SP)
    terminal.isFocusable = true
    terminal.isFocusableInTouchMode = true
    terminal.attachSession(session)
    addView(terminal, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun feed(base64: String) {
    val bytes = Base64.getDecoder().decode(base64)
    post { session.append(bytes, bytes.size) }
  }

  fun reset() = post { session.reset() }

  /** `sp`: scaled pixels, so the text follows the screen's density and the system's font size. */
  fun setFontSize(sp: Int) {
    if (sp == fontSp) return
    fontSp = sp
    terminal.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp.toFloat(), resources.displayMetrics).roundToInt())
    terminal.invalidate() // Termux redraws only when the columns or rows changed
  }

  /** A font the app loaded (expo-font registers them with React Native's font manager), else the system monospace. */
  fun setTypefaceName(name: String?) {
    val face = if (name.isNullOrBlank()) null
      else try { ReactFontManager.getInstance().getTypeface(name, Typeface.NORMAL, context.assets) } catch (_: Exception) { null }
    terminal.setTypeface(face ?: Typeface.MONOSPACE)
  }

  /** harns's terminal palette: foreground, background, cursor and the 16 ANSI colours (#rrggbb). */
  fun setTheme(theme: Map<String, Any?>) {
    val props = Properties()
    (theme["foreground"] as? String)?.let { props["foreground"] = it }
    (theme["background"] as? String)?.let { props["background"] = it; setBackgroundColor(android.graphics.Color.parseColor(it)) }
    (theme["cursor"] as? String)?.let { props["cursor"] = it }
    (theme["ansi"] as? List<*>)?.forEachIndexed { i, c -> if (c is String && i < 16) props["color$i"] = c }
    TerminalColors.COLOR_SCHEME.updateWith(props)
    session.emulator?.mColors?.reset()
    terminal.onScreenUpdated()
  }

  /** E Ink: the terminal drawn black on white, whatever colours the program and the theme use. */
  fun setMonochrome(on: Boolean) = terminal.setMonochrome(on)

  fun showKeyboard() {
    terminal.requestFocus()
    (context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(terminal, 0)
  }

  // ─── TerminalSessionClient ───
  override fun onTextChanged(changedSession: TerminalSession) = terminal.onScreenUpdated()
  override fun onTitleChanged(changedSession: TerminalSession) {}
  override fun onSessionFinished(finishedSession: TerminalSession) {}
  override fun onCopyTextToClipboard(session: TerminalSession, text: String?) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
    cm.setPrimaryClip(android.content.ClipData.newPlainText("terminal", text ?: ""))
  }
  override fun onPasteTextFromClipboard(session: TerminalSession?) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
    cm.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString()?.let { this.session.paste(it) }
  }
  override fun onBell(session: TerminalSession) {}
  override fun onColorsChanged(session: TerminalSession) = terminal.onScreenUpdated()
  override fun onTerminalCursorStateChange(state: Boolean) {}
  override fun getTerminalCursorStyle(): Int? = null

  // ─── TerminalViewClient ───
  /** A pinch: `scale` has built up since the last step. The new size re-measures the grid, which reports onResize. */
  override fun onScale(scale: Float): Float {
    val zoom = pinchStep(fontSp, scale, minFontSize..maxFontSize)
    if (zoom.sp != fontSp) {
      setFontSize(zoom.sp)
      onFontSize(mapOf("size" to zoom.sp))
    }
    return zoom.scale
  }
  override fun onSingleTapUp(e: MotionEvent?) = showKeyboard()
  override fun shouldBackButtonBeMappedToEscape() = false
  override fun shouldEnforceCharBasedInput() = true
  override fun shouldUseCtrlSpaceWorkaround() = false
  override fun isTerminalViewSelected() = true
  override fun copyModeChanged(copyMode: Boolean) {}
  override fun onKeyDown(keyCode: Int, e: KeyEvent?, session: TerminalSession?) = false
  override fun onKeyUp(keyCode: Int, e: KeyEvent?) = false
  override fun onLongPress(event: MotionEvent?) = false
  override fun readControlKey() = false
  override fun readAltKey() = false
  override fun readShiftKey() = false
  override fun readFnKey() = false
  override fun onCodePoint(codePoint: Int, ctrlDown: Boolean, session: TerminalSession?) = false
  override fun onEmulatorSet() {}

  // logs (both clients)
  override fun logError(tag: String?, message: String?) { android.util.Log.e(tag, message ?: "") }
  override fun logWarn(tag: String?, message: String?) { android.util.Log.w(tag, message ?: "") }
  override fun logInfo(tag: String?, message: String?) {}
  override fun logDebug(tag: String?, message: String?) {}
  override fun logVerbose(tag: String?, message: String?) {}
  override fun logStackTraceWithMessage(tag: String?, message: String?, e: Exception?) { android.util.Log.e(tag, message, e) }
  override fun logStackTrace(tag: String?, e: Exception?) { android.util.Log.e(tag, "error", e) }
}
