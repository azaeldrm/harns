package dev.azaeldrm.harns.voice

/** A model's download as Settings shows it (index.ts's ModelState): [status] absent, paused, waiting, downloading,
 * ready or failed, why it failed, and [bytes] on the phone of [size]. Pure, so the rules are unit-tested. */
internal data class Shown(val status: String, val problem: String?, val bytes: Long, val size: Long) {
  val percent get() = if (status == "ready") 100 else if (size <= 0) 0 else (bytes.coerceIn(0, size) * 100 / size).toInt().coerceAtMost(99)

  companion object {
    /**
     * Whisper on the NPU needs two downloads, its [encoder] and [whisper]'s file, and Settings shows them as one: ready
     * when both are; otherwise the size and bytes of what's still to come (Whisper's only while it isn't on the phone),
     * a failure first (the encoder's), then a download running, then one waiting for Wi-Fi. On a phone it can't run on
     * ([supported] false) it's never more than absent.
     */
    fun npu(encoder: Shown, whisper: Shown, supported: Boolean): Shown {
      val whisperDone = whisper.status == "ready"
      val size = encoder.size + if (whisperDone) 0 else whisper.size
      val bytes = encoder.bytes + if (whisperDone) 0 else whisper.bytes
      if (!supported) return Shown("absent", null, 0, size)
      val both = listOf(encoder, whisper)
      val failed = both.firstOrNull { it.status == "failed" }
      val status = when {
        encoder.status == "ready" && whisperDone -> "ready"
        failed != null -> "failed"
        both.any { it.status == "downloading" } -> "downloading"
        both.any { it.status == "waiting" } -> "waiting"
        bytes > 0 -> "paused"
        else -> "absent"
      }
      return Shown(status, failed?.problem, bytes, size)
    }
  }
}
