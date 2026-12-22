import dev.azaeldrm.harns.keys.core.BackSwipe
import dev.azaeldrm.harns.keys.core.Binding
import dev.azaeldrm.harns.keys.core.LoneTap
import dev.azaeldrm.harns.keys.core.bindingFor
import dev.azaeldrm.harns.keys.core.chordOf
import dev.azaeldrm.harns.keys.core.leavesText
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RulesTest {
  private val table = listOf(
    Binding("enter", "end", needs = setOf("recording")),
    Binding("enter", "send", needs = setOf("box")),
    Binding("escape", "escape"),
    Binding("alt-up", "agentUp", needs = setOf("agents"), terminal = true),
    Binding("ctrl-v", "paste", needs = setOf("box", "paste"), image = true),
  )
  private fun press(chord: String, vararg taking: String, hardware: Boolean = true, terminal: Boolean = false, image: Boolean = false) =
    bindingFor(chord, hardware, table, taking.toSet(), terminal) { image }?.key

  @Test fun `a chord is written with ctrl, alt and shift in that order`() {
    assertEquals("up", chordOf("up", ctrl = false, alt = false, shift = false))
    assertEquals("ctrl-alt-shift-up", chordOf("up", ctrl = true, alt = true, shift = true))
  }
  @Test fun `a shortcut is taken only while all it needs is`() {
    assertEquals("send", press("enter", "box"))
    assertNull(press("enter"))
    assertNull(press("ctrl-v", "box", image = true))
    assertEquals("escape", press("escape"))
  }
  @Test fun `the first that fits wins`() { assertEquals("end", press("enter", "box", "recording")) }
  @Test fun `one with more held is another`() {
    assertNull(press("shift-enter", "box"))
    assertNull(press("alt-shift-up", "agents"))
  }
  @Test fun `the on-screen keyboard's keys are left alone`() { assertNull(press("enter", "box", hardware = false)) }
  @Test fun `a focused terminal gets every key but the ones that say otherwise`() {
    assertNull(press("escape", terminal = true))
    assertEquals("agentUp", press("alt-up", "agents", terminal = true))
  }
  @Test fun `an image is pasted only when the clipboard has one`() {
    assertEquals("paste", press("ctrl-v", "box", "paste", image = true))
    assertNull(press("ctrl-v", "box", "paste"))
  }
  @Test fun `a key down and up on its own is a tap, once`() {
    val tap = LoneTap()
    tap.down(1000, alone = true)
    assertTrue(tap.up(1120))
    assertFalse(tap.up(1130))
  }
  @Test fun `held with another key, held long, or pressed while another is, it isn't`() {
    val tap = LoneTap()
    tap.down(1000, alone = true); tap.other()
    assertFalse(tap.up(1120))
    tap.down(2000, alone = true)
    assertFalse(tap.up(2000 + LoneTap.TAP_MS + 1))
    tap.down(4000, alone = false)
    assertFalse(tap.up(4100))
  }
  @Test fun `after one that wasn't, the next can be`() {
    val tap = LoneTap()
    tap.down(1000, alone = true); tap.other(); tap.up(1100)
    tap.down(1500, alone = true)
    assertTrue(tap.up(1600))
  }

  @Test fun `an arrow at the text's end would leave the box`() {
    assertTrue(leavesText("up", 0, 0, 5))
    assertTrue(leavesText("left", 0, 0, 5))
    assertTrue(leavesText("down", 5, 5, 5))
    assertTrue(leavesText("right", 5, 5, 5))
    assertFalse(leavesText("up", 3, 3, 5))
    assertFalse(leavesText("down", 0, 0, 5))
    assertFalse(leavesText("up", 0, 5, 5))
    assertFalse(leavesText("ctrl-up", 0, 0, 5))
  }

  @Test fun `a swipe to the right is told once, however far it goes on`() {
    val s = BackSwipe(); s.begin(busy = false)
    assertFalse(s.moved(60f, 5f))
    assertTrue(s.moved(130f, 10f))
    assertFalse(s.moved(300f, 10f))
    s.begin(busy = false)
    assertTrue(s.moved(130f, 0f))
  }
  @Test fun `to the left, short, or mostly down is no swipe`() {
    for ((dx, dy) in listOf(-300f to 0f, 100f to 0f, 150f to 100f, 150f to -100f)) { val s = BackSwipe(); s.begin(busy = false); assertFalse(s.moved(dx, dy)) }
  }
  @Test fun `one that starts over something that scrolls that way never is`() {
    val s = BackSwipe(); s.begin(busy = true)
    assertFalse(s.moved(500f, 0f))
  }
  @Test fun `nothing moves before a gesture begins`() { assertFalse(BackSwipe().moved(500f, 0f)) }

  @Test fun `scroll steps add up, and a pause starts over`() {
    val s = BackSwipe()
    assertFalse(s.scrolled(70f, 0f, 1000) { false })
    assertTrue(s.scrolled(70f, 0f, 1050) { false })
    assertFalse(s.scrolled(200f, 0f, 1100) { false }) // the same gesture
    assertFalse(s.scrolled(70f, 0f, 2000) { false })
    assertFalse(s.scrolled(70f, 0f, 3000) { false }) // two short ones
  }
  @Test fun `scroll steps over a code block that can move are the code block's`() {
    val s = BackSwipe()
    assertFalse(s.scrolled(90f, 0f, 1000) { true })
    assertFalse(s.scrolled(90f, 0f, 1050) { false })
  }
}
