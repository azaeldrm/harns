package dev.azaeldrm.harns.voice

/** How many threads a speech model gets: the cores outside the slowest cluster (6 of the S24 Ultra's 8), from each core's top
 * frequency; half the cores when those can't be read. At least 2, at most 6. */
internal fun threadsFor(maxFreqs: List<Long>, cores: Int): Int {
  val known = maxFreqs.filter { it > 0 }
  val fast = if (known.size == cores && known.distinct().size > 1) known.count { it > known.min() } else cores / 2
  return fast.coerceIn(2, 6)
}
