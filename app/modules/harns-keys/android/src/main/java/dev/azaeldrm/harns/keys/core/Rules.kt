package dev.azaeldrm.harns.keys.core

import kotlin.math.abs

/**
 * One shortcut, as src/services/key-table.ts has it: `key` is told when `chord` is pressed, and `up` when it's let go.
 * It's taken only while JS wants everything in `needs`; in a focused terminal only with `terminal`, and with `image` only
 * while the clipboard holds an image and no text.
 */
class Binding(val chord: String, val key: String, val up: String? = null, val needs: Set<String> = emptySet(), val terminal: Boolean = false, val image: Boolean = false)

/** A key with what's held with it, as the table writes it: "ctrl-alt-shift-up", in that order. */
fun chordOf(key: String, ctrl: Boolean, alt: Boolean, shift: Boolean): String =
  (if (ctrl) "ctrl-" else "") + (if (alt) "alt-" else "") + (if (shift) "shift-" else "") + key

/**
 * The first shortcut a press is, or null to leave it to the app's views. Only a hardware keyboard's: the on-screen one's
 * Enter stays a new line. `terminal`: a terminal has the focus, and takes every key but the ones that say otherwise.
 */
fun bindingFor(chord: String, hardware: Boolean, bindings: List<Binding>, taking: Set<String>, terminal: Boolean, image: () -> Boolean): Binding? =
  if (!hardware) null
  else bindings.firstOrNull { it.chord == chord && (it.terminal || !terminal) && taking.containsAll(it.needs) && (!it.image || image()) }

/**
 * Whether an arrow has nowhere left to go in a text of `length` with the cursor from `start` to `end`: Android would then
 * move the focus out of the box, where on a desktop the cursor just stays.
 */
fun leavesText(chord: String, start: Int, end: Int, length: Int): Boolean = start == end && when (chord) {
  "up", "left" -> start == 0
  "down", "right" -> end == length
  else -> false
}

/**
 * A tap of a key that is otherwise held with others: down and up again within TAP_MS, with nothing pressed, clicked or
 * scrolled in between.
 */
class LoneTap {
  private var since: Long? = null

  fun down(atMs: Long, alone: Boolean) { since = if (alone) atMs else null }
  /** Something else happened: what's held isn't a tap. */
  fun other() { since = null }
  /** Let go: true when that makes it a tap. */
  fun up(atMs: Long): Boolean = since?.let { atMs - it <= TAP_MS }.also { since = null } == true

  companion object { const val TAP_MS = 600L }
}

/**
 * Two fingers moved left to right on a touchpad, told once per gesture. Distances are in dp. A gesture that starts over
 * something that can itself scroll that way (`busy`: a code block, a table) is that thing's, to its end.
 */
class BackSwipe {
  private var x = 0f
  private var y = 0f
  private var over = true
  private var lastMs = 0L

  fun begin(busy: Boolean) { x = 0f; y = 0f; over = busy }

  /** The fingers' distance from where they began; true when that makes it a swipe. */
  fun moved(dx: Float, dy: Float): Boolean {
    if (over) return false
    x = dx; y = dy
    if (x < REACH || x < abs(y) * STRAIGHT) return false
    over = true
    return true
  }

  /** One scroll step, from a touchpad Android sees as a mouse: a pause starts a new gesture. */
  fun scrolled(dx: Float, dy: Float, atMs: Long, busy: () -> Boolean): Boolean {
    if (atMs - lastMs > PAUSE_MS) begin(busy())
    lastMs = atMs
    return moved(x + dx, y + dy)
  }

  companion object {
    /** Far enough to be meant. */
    const val REACH = 120f
    /** How much more sideways than up or down it has to go. */
    const val STRAIGHT = 2f
    const val PAUSE_MS = 250L
  }
}
