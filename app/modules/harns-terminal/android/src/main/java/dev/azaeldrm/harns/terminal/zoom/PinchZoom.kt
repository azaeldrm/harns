package dev.azaeldrm.harns.terminal.zoom

/** What a pinch does next: the text size (sp), and the accumulated scale to carry on from. */
data class Zoom(val sp: Int, val scale: Float)

/**
 * One step of a pinch, at Termux's app's thresholds: once the accumulated `scale` passes 1.1 or 0.9, the size moves 1 sp
 * within `sizes` and the scale starts over at 1.
 */
fun pinchStep(sp: Int, scale: Float, sizes: IntRange): Zoom = when {
  scale > 1.1f -> Zoom((sp + 1).coerceIn(sizes), 1f)
  scale < 0.9f -> Zoom((sp - 1).coerceIn(sizes), 1f)
  else -> Zoom(sp, scale)
}
