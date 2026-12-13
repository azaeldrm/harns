package dev.azaeldrm.harns.voice

/**
 * A model's download as Settings shows it (index.ts's ModelState): [status] absent, needs, update, paused, waiting,
 * downloading, ready or failed, why it failed, optional [needs] (the shared model whose files this one also needs),
 * and [bytes] on the phone of [size]. Pure, so the rules are unit-tested.
 */
internal data class Shown(
  val status: String,
  val problem: String?,
  val bytes: Long,
  val size: Long,
  val needs: String? = null,
) {
  val percent get() = when (status) {
    "ready" -> 100
    "needs", "update" -> 0
    else -> if (size <= 0) 0 else (bytes.coerceIn(0, size) * 100 / size).toInt().coerceAtMost(99)
  }

  companion object {
    /**
     * An NPU model needs two downloads, its [encoder] and its [decoder] GGUF, and Settings shows them as one:
     * - On a phone it can't run on ([supported] false) it's never more than absent.
     * - When the decoder is shared ([includeDecoderAlways] false, as Whisper has its own row):
     *   - If the encoder hasn't been started (`absent`), another model's independent download/pause/failure of the
     *     decoder does not make this row look started; it stays `absent` (with the combined size until the decoder is
     *     ready).
     *   - If the encoder is already on the phone (`ready`) and the shared decoder is missing, it is never faked as a
     *     half-finished `paused` download: while the decoder is downloading/waiting/failed, this row reflects the
     *     decoder's transfer with [needs] = [decoderId]; otherwise it reports `needs` with [bytes] = the encoder's
     *     installed size on disk, [size] = remaining decoder bytes needed, and [needs] = [decoderId].
     * - When the decoder is owned privately ([includeDecoderAlways] true, e.g. Cohere 2B on NPU), both always count.
     */
    fun npu(
      encoder: Shown,
      decoder: Shown,
      supported: Boolean,
      includeDecoderAlways: Boolean = false,
      decoderId: String? = ModelPin.whisper.id,
    ): Shown {
      val decoderDone = decoder.status == "ready"
      val countDecoder = includeDecoderAlways || !decoderDone
      val size = encoder.size + if (countDecoder) decoder.size else 0
      val bytes = encoder.bytes + if (countDecoder) decoder.bytes else 0
      if (!supported) return Shown("absent", null, 0, size)

      if (!includeDecoderAlways && encoder.status == "absent") {
        return Shown("absent", null, 0, size)
      }
      if (!includeDecoderAlways && encoder.status == "ready" && !decoderDone) {
        return when (decoder.status) {
          "failed" -> Shown("failed", decoder.problem, decoder.bytes, decoder.size, needs = decoderId)
          "downloading" -> Shown("downloading", null, decoder.bytes, decoder.size, needs = decoderId)
          "waiting" -> Shown("waiting", null, decoder.bytes, decoder.size, needs = decoderId)
          else -> Shown("needs", null, encoder.bytes, (decoder.size - decoder.bytes).coerceAtLeast(0L), needs = decoderId)
        }
      }

      val both = listOf(encoder, decoder)
      val failed = both.firstOrNull { it.status == "failed" }
      if (failed == null && both.none { it.status == "downloading" || it.status == "waiting" } && encoder.status == "update") {
        return Shown("update", null, bytes, (size - bytes).coerceAtLeast(0L))
      }
      val status = when {
        encoder.status == "ready" && decoderDone -> "ready"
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
