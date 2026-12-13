package dev.azaeldrm.harns.voice

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * A 16 kHz mono WAV file's samples, for transcribeFile (a test hook: the emulator has no microphone).
 * 16-bit PCM or 32-bit float only; anything else throws with what it is, since transcribe.cpp takes 16 kHz mono and
 * harns doesn't resample.
 */
internal object Wav {
  fun samples(bytes: ByteArray): FloatArray {
    val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    require(bytes.size >= 12 && tag(bytes, 0) == "RIFF" && tag(bytes, 8) == "WAVE") { "Not a WAV file" }
    var at = 12
    var format = -1; var channels = 0; var rate = 0; var bits = 0
    while (at + 8 <= bytes.size) {
      val id = tag(bytes, at)
      val size = b.getInt(at + 4).toLong() and 0xffffffffL
      val body = at + 8
      if (id == "fmt ") {
        format = b.getShort(body).toInt() and 0xffff
        channels = b.getShort(body + 2).toInt()
        rate = b.getInt(body + 4)
        bits = b.getShort(body + 14).toInt()
        // WAVE_FORMAT_EXTENSIBLE: the real format is the subformat GUID's first two bytes
        if (format == 0xfffe && size >= 26) format = b.getShort(body + 24).toInt() and 0xffff
      } else if (id == "data") {
        require(format == 1 && bits == 16 || format == 3 && bits == 32) { "WAV must be 16-bit PCM or 32-bit float, not format $format/$bits-bit" }
        require(channels == 1 && rate == RATE) { "WAV must be 16 kHz mono, not $rate Hz with $channels channels" }
        val end = minOf(bytes.size.toLong(), body + size).toInt()
        val n = (end - body) / (bits / 8)
        return FloatArray(n) { i -> if (bits == 16) b.getShort(body + i * 2) / 32768f else b.getFloat(body + i * 4) }
      }
      at = body + size.toInt() + (size.toInt() and 1) // chunks are padded to even sizes
    }
    throw IllegalArgumentException("WAV has no audio")
  }

  /** Encodes 16 kHz mono float samples (`-1..1`) as a 16-bit PCM WAV (to keep a failed recording). */
  fun encodePcm16(samples: FloatArray): ByteArray {
    val dataBytes = samples.size * 2
    val out = ByteArray(44 + dataBytes)
    val b = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN)
    out[0] = 'R'.code.toByte(); out[1] = 'I'.code.toByte(); out[2] = 'F'.code.toByte(); out[3] = 'F'.code.toByte()
    b.putInt(4, 36 + dataBytes)
    out[8] = 'W'.code.toByte(); out[9] = 'A'.code.toByte(); out[10] = 'V'.code.toByte(); out[11] = 'E'.code.toByte()
    out[12] = 'f'.code.toByte(); out[13] = 'm'.code.toByte(); out[14] = 't'.code.toByte(); out[15] = ' '.code.toByte()
    b.putInt(16, 16)
    b.putShort(20, 1) // PCM
    b.putShort(22, 1) // mono
    b.putInt(24, RATE)
    b.putInt(28, RATE * 2)
    b.putShort(32, 2)
    b.putShort(34, 16)
    out[36] = 'd'.code.toByte(); out[37] = 'a'.code.toByte(); out[38] = 't'.code.toByte(); out[39] = 'a'.code.toByte()
    b.putInt(40, dataBytes)
    for (i in samples.indices) {
      val v = (samples[i].coerceIn(-1f, 1f) * 32767f).toInt().coerceIn(-32768, 32767)
      b.putShort(44 + i * 2, v.toShort())
    }
    return out
  }

  private fun tag(bytes: ByteArray, at: Int) = String(bytes, at, 4, Charsets.US_ASCII)
}
