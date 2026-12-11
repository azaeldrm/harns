import android.graphics.Canvas
import android.graphics.Typeface
import com.termux.terminal.TerminalSession
import com.termux.terminal.TerminalSessionClient
import com.termux.terminal.TextStyle
import com.termux.view.TerminalRenderer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val INK = 0xff000000.toInt()
private const val PAPER = 0xffffffff.toInt()
private const val HIDE_CURSOR = "\u001b[?25l"

class RendererTest {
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

  /** What `output` draws on a 20×4 screen; `selected` selects the first row's columns up to and including it. */
  private fun draw(output: String, monochrome: Boolean = true, selected: Int? = null): List<Canvas.Draw> {
    val session = TerminalSession(100, client, object : TerminalSession.RemoteIO {
      override fun send(data: ByteArray) {}
      override fun resize(columns: Int, rows: Int) {}
    })
    session.updateSize(20, 4, 10, 20)
    val bytes = output.toByteArray()
    session.append(bytes, bytes.size)
    val canvas = Canvas()
    val y = if (selected == null) -1 else 0
    TerminalRenderer(20, Typeface()).render(session.emulator, canvas, 0, y, y, if (selected == null) -1 else 0, selected ?: -1, monochrome)
    return canvas.draws
  }

  private fun List<Canvas.Draw>.textWith(s: String) = first { it.text?.contains(s) == true }

  /** The color behind the first row's cell at `column`: the last fill or filled rectangle covering it. */
  private fun List<Canvas.Draw>.behind(column: Int): Int {
    val x = column * 10 + 5f
    return last { it.text == null && !it.stroked && x > it.left && x < it.right && 10f > it.top && 10f < it.bottom }.color
  }

  @Test fun everyColourIsBlackOnWhite() {
    val colours = listOf("31", "97", "44", "103", "38;5;250", "48;5;17", "38;2;200;200;200", "48;2;30;30;30",
      "2;37", "1;33;45", "7;7;27;38;5;231")
    for (sgr in colours) {
      val drawn = draw("$HIDE_CURSOR\u001b[${sgr}mword\u001b[0m")
      assertEquals(INK, drawn.textWith("word").color, "text of SGR $sgr")
      assertEquals(PAPER, drawn.behind(0), "background of SGR $sgr")
      assertTrue(drawn.all { it.color == INK || it.color == PAPER }, "only black and white with SGR $sgr")
    }
  }

  @Test fun inverseIsWhiteOnBlackAndBoldAndUnderlineStay() {
    val drawn = draw("$HIDE_CURSOR\u001b[7;38;2;1;2;3mflip\u001b[0m \u001b[1;4;32mloud\u001b[0m")
    assertEquals(PAPER, drawn.textWith("flip").color)
    assertEquals(INK, drawn.behind(0))
    assertEquals(PAPER, drawn.behind(4))
    val loud = drawn.textWith("loud")
    assertEquals(listOf(true, true, INK), listOf(loud.bold, loud.underline, loud.color))
  }

  @Test fun theSelectionAndAReversedScreenAreWhiteOnBlack() {
    val selection = draw("${HIDE_CURSOR}picked rest", selected = 5)
    assertEquals(PAPER, selection.textWith("picked").color)
    assertEquals(INK, selection.behind(0))
    assertEquals(INK, selection.textWith("rest").color)

    val reversed = draw("$HIDE_CURSOR\u001b[?5hnight \u001b[7mday\u001b[0m")
    assertEquals(PAPER, reversed.textWith("night").color)
    assertEquals(INK, reversed.behind(0))
    assertEquals(INK, reversed.textWith("day").color)
    assertEquals(PAPER, reversed.behind(6))
  }

  @Test fun theCursorShowsOnWhiteAndOnBlackCells() {
    // the cursor sits on the b
    val block = draw("abc\u001b[1;2H")
    assertEquals(PAPER, block.textWith("b").color)
    assertEquals(INK, block.behind(1))
    assertEquals(PAPER, block.behind(0))

    val onInverse = draw("\u001b[7mabc\u001b[1;2H")
    assertEquals(INK, onInverse.textWith("b").color)
    assertEquals(PAPER, onInverse.behind(1))
    assertEquals(listOf(INK), onInverse.filter { it.stroked }.map { it.color }, "outlined")

    for (shape in listOf(4, 6)) { // underline, bar
      // the last thing filled inside the b's cell is the cursor
      fun List<Canvas.Draw>.cursor() = last { it.text == null && it.left >= 10f && it.right <= 20f }.color
      assertEquals(INK, draw("\u001b[$shape qabc\u001b[1;2H").cursor(), "cursor $shape on white")
      assertEquals(PAPER, draw("\u001b[$shape q\u001b[7mabc\u001b[1;2H").cursor(), "cursor $shape on black")
    }
  }

  @Test fun withoutMonochromeTheProgramsColoursAreDrawn() {
    val drawn = draw("$HIDE_CURSOR\u001b[38;2;10;20;30;48;2;40;50;60mrgb\u001b[0m \u001b[2;38;2;90;90;90mdim\u001b[0m", monochrome = false)
    assertEquals(0xff0a141e.toInt(), drawn.textWith("rgb").color)
    assertEquals(0xff28323c.toInt(), drawn.behind(0))
    assertEquals(0xff3c3c3c.toInt(), drawn.textWith("dim").color)
    assertEquals(INK, draw("$HIDE_CURSOR\u001b[2;38;5;231mdim", monochrome = true).textWith("dim").color)
    assertTrue(drawn.none { it.color == TextStyle.COLOR_INDEX_FOREGROUND }, "indexes are resolved")
  }
}
