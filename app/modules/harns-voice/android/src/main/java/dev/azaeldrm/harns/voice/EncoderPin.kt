package dev.azaeldrm.harns.voice

import java.net.URL

/** One file harns takes out of a pinned zip: its [entry] name in the archive, the [file] name it's kept under, and what
 * the archive's directory must say about it (deflated, [compressedSize], [size], [crc32]) and its unpacked SHA-256. */
internal data class ZipFilePin(val entry: String, val file: String, val compressedSize: Long, val size: Long, val crc32: Long, val sha256: String) {
  /** Whether the archive's directory describes exactly this file. */
  fun matches(e: Zip.Entry) = e.name == entry && e.method == 8 && e.compressedSize == compressedSize && e.size == size && e.crc32 == crc32
  /** Whether an unpacked file is this one: its exact size and SHA-256. */
  fun matches(length: Long, digest: ByteArray) = length == size && ModelPin.hex(digest) == sha256
}

/** Common shape of an NPU encoder download: either entries extracted from a zip ([EncoderPin]) or individual pinned
 * files under a base URL ([DirectEncoderPin]). Pure, unit-tested. */
internal sealed interface EncoderSpec {
  val name: String
  /** Bytes kept on the phone once installed. */
  val size: Long
  /** Short key derived from every file's SHA-256, in the folder name, so a new pin never reads an old folder. */
  val key: String
  val folderName: String
  val partName: String
  /** Whether the hosting URL is configured (false while a placeholder host is in place). */
  val configured: Boolean
}

/**
 * Files downloaded out of a zip archive at [url] (exactly [zipSize] bytes) with HTTP Range requests, without the rest of
 * it, pinned by the archive's release in the address, its size, and each file's entry and SHA-256. Pure, unit-tested.
 * Anything that doesn't match (the archive moved, grew, or holds other files) makes the download unavailable rather than
 * reading something else.
 */
internal class EncoderPin(override val name: String, val url: String, val zipSize: Long, val files: List<ZipFilePin>) : EncoderSpec {
  /** Bytes kept on the phone once unpacked. */
  override val size get() = files.sumOf { it.size }
  /** Bytes the download fetches. */
  val download get() = files.sumOf { it.compressedSize }
  /** A short key from every file's SHA-256, in the folder's name, so a new pin never reads an old folder. */
  override val key get() = files.joinToString("") { it.sha256.take(8) }
  override val folderName get() = "$name-$key"
  override val partName get() = "$name-$key.part"
  override val configured get() = true

  /** The pinned files' places in the archive, from its directory, or null when it doesn't hold exactly them. */
  fun locate(entries: List<Zip.Entry>): List<Pair<ZipFilePin, Zip.Entry>>? = files.map { pin ->
    val e = entries.singleOrNull { it.name == pin.entry } ?: return null
    if (!pin.matches(e)) return null
    pin to e
  }

  /** Only the host it's published on, over HTTPS on the default port, with no credentials in the address. */
  fun allowed(target: URL) = ModelPin.safe(target) && target.host.lowercase() == URL(url).host.lowercase()

  /** Progress of [fetched] compressed bytes, kept under 100 until every file is unpacked and checked. */
  fun percent(fetched: Long) = (fetched.coerceIn(0, download) * 100 / download).toInt().coerceAtMost(99)

  companion object {
    const val PREFIX = "whisper-npu-encoder-"
    private const val FOLDER = "whisper_large_v3_turbo_quantized-precompiled_qnn_onnx-w8a16-qualcomm_snapdragon_8gen3"

    /**
     * Whisper large-v3-turbo's encoder, quantized (w8a16) and compiled by Qualcomm for the Snapdragon 8 Gen 3's NPU
     * (AI Hub release v0.68.0, QAIRT 2.50; Qualcomm AI Hub Model License, see the module's LICENSES.md). Qualcomm
     * publishes it only inside this zip (linked from huggingface.co/qualcomm/Whisper-Large-V3-Turbo-Quantized's
     * release_assets.json), beside a decoder harns doesn't use: only the encoder's two files are fetched, 563 MB.
     */
    val whisperNpu = EncoderPin(PREFIX.removeSuffix("-"),
      "https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/whisper_large_v3_turbo_quantized/releases/v0.68.0/$FOLDER.zip",
      823_721_740L, listOf(
        ZipFilePin("$FOLDER/encoder.onnx", "encoder.onnx", 863L, 4_644L, 0x7c848e83L,
          "716f95058b4ce16fdd30a0333c61d33794b420478dad696c015f00211f357b15"),
        ZipFilePin("$FOLDER/encoder.bin", "encoder.bin", 562_863_392L, 686_112_520L, 0xcb1265bfL,
          "c9403eaa9c4b4313419d650e316be7cc1c9020cd8cd716ed909ddb0b61f0886a"),
      ))
  }
}
