import com.termux.terminal.TerminalSession
import com.termux.terminal.TerminalSessionClient
import com.termux.terminal.TextStyle
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class EmulatorTest {
  private val sent = mutableListOf<ByteArray>()
  private val sizes = mutableListOf<Pair<Int, Int>>()
  private val client = object : TerminalSessionClient {
    override fun onTextChanged(s: TerminalSession) {}
    override fun onTitleChanged(s: TerminalSession) {}
    override fun onSessionFinished(s: TerminalSession) {}
    override fun onCopyTextToClipboard(s: TerminalSession, text: String?) {}
    override fun onPasteTextFromClipboard(s: TerminalSession?) {}
    override fun onBell(s: TerminalSession) {}
    override fun onColorsChanged(s: TerminalSession) {}
    override fun onTerminalCursorStateChange(state: Boolean) {}
    override fun getTerminalCursorStyle(): Int? = null
    override fun logError(tag: String?, message: String?) {}
    override fun logWarn(tag: String?, message: String?) {}
    override fun logInfo(tag: String?, message: String?) {}
    override fun logDebug(tag: String?, message: String?) {}
    override fun logVerbose(tag: String?, message: String?) {}
    override fun logStackTraceWithMessage(tag: String?, message: String?, e: Exception?) {}
    override fun logStackTrace(tag: String?, e: Exception?) {}
  }
  private fun session(cols: Int = 40, rows: Int = 10) = TerminalSession(100, client, object : TerminalSession.RemoteIO {
    override fun send(data: ByteArray) { sent += data }
    override fun resize(columns: Int, rows: Int) { sizes += columns to rows }
  }).also { it.updateSize(cols, rows, 10, 20) }
  private fun TerminalSession.feed(s: String) { val b = s.toByteArray(); append(b, b.size) }

  @Test fun ansiColouredTextLandsWithItsColour() {
    val s = session()
    s.feed("\u001b[31mred\u001b[0m plain")
    val row = s.emulator.screen.allocateFullLineIfNecessary(0)
    assertEquals("red plain", s.emulator.screen.transcriptText.trim())
    assertEquals(1, TextStyle.decodeForeColor(row.getStyle(0)), "red is ANSI colour 1")
    assertEquals(TextStyle.COLOR_INDEX_FOREGROUND, TextStyle.decodeForeColor(row.getStyle(4)), "plain is the default foreground")
  }

  @Test fun cursorMovementPlacesText() {
    val s = session()
    s.feed("abc\u001b[2;5Hxy")
    val lines = s.emulator.screen.transcriptText.lines()
    assertEquals("abc", lines[0].trimEnd())
    assertEquals("    xy", lines[1].trimEnd())
  }

  @Test fun typingGoesOutThroughTheRemoteIoAsUtf8() {
    val s = session()
    s.writeCodePoint(false, 'é'.code)
    s.writeCodePoint(true, 'b'.code) // alt+b
    assertEquals(listOf("c3a9", "1b62"), sent.map { it.joinToString("") { b -> "%02x".format(b) } })
  }

  @Test fun aResizeIsReportedToTheRemoteSide() {
    val s = session(40, 10)
    s.updateSize(80, 24, 10, 20)
    assertEquals(listOf(40 to 10, 80 to 24), sizes)
    assertTrue(s.emulator.mColumns == 80 && s.emulator.mRows == 24)
  }

  @Test fun pasteHonoursBracketedPasteMode() {
    val s = session()
    s.feed("\u001b[?2004h")
    s.paste("echo one\necho two")
    val out = sent.joinToString("") { String(it) }
    assertEquals("\u001b[200~echo one\recho two\u001b[201~", out)
  }
}
