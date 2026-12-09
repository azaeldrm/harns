package dev.azaeldrm.harns.voice

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Just enough of the zip format to download a few files out of a large archive with HTTP Range requests (Whisper's NPU
 * encoder, which Qualcomm publishes only inside a zip with a decoder harns doesn't use). Pure, so it's unit-tested
 * without a phone. Only plain zips: an archive needing zip64 or encryption doesn't match the pin anyway.
 */
internal object Zip {
  /** The bytes from the archive's end that always hold its end-of-central-directory record (22 bytes, plus a comment
   * of at most 64 KiB). */
  const val TAIL = 22 + 65_535

  /** Where the central directory is: [offset] and [size] in bytes, [count] entries. */
  data class Directory(val offset: Long, val size: Long, val count: Int)

  /** One entry of the central directory. */
  data class Entry(val name: String, val method: Int, val crc32: Long, val compressedSize: Long, val size: Long, val headerOffset: Long)

  private fun le(bytes: ByteArray, from: Int = 0, length: Int = bytes.size - from) =
    ByteBuffer.wrap(bytes, from, length).slice().order(ByteOrder.LITTLE_ENDIAN)

  /** The directory, from [tail] (the archive's last bytes, [zipSize] in all), or null when there's no plain record. */
  fun directory(tail: ByteArray, zipSize: Long): Directory? {
    for (at in tail.size - 22 downTo 0) {
      val b = le(tail, at, 22)
      if (b.getInt(0) != 0x06054b50) continue
      // the comment must run exactly to the end, or these four bytes were inside it
      if (at + 22 + (b.getShort(20).toInt() and 0xffff) != tail.size) continue
      val count = b.getShort(10).toInt() and 0xffff
      val size = b.getInt(12).toLong() and 0xffffffffL
      val offset = b.getInt(16).toLong() and 0xffffffffL
      if (count == 0xffff || size == 0xffffffffL || offset == 0xffffffffL) return null // zip64
      if (offset + size > zipSize - (tail.size - at)) return null
      return Directory(offset, size, count)
    }
    return null
  }

  /** The central directory's entries, or null when it doesn't parse. */
  fun entries(directory: ByteArray, count: Int): List<Entry>? {
    val out = ArrayList<Entry>(count)
    var at = 0
    repeat(count) {
      if (at + 46 > directory.size) return null
      val b = le(directory, at, 46)
      if (b.getInt(0) != 0x02014b50) return null
      val nameLength = b.getShort(28).toInt() and 0xffff
      val extra = b.getShort(30).toInt() and 0xffff
      val comment = b.getShort(32).toInt() and 0xffff
      if (at + 46 + nameLength > directory.size) return null
      out += Entry(
        name = String(directory, at + 46, nameLength, Charsets.UTF_8),
        method = b.getShort(10).toInt() and 0xffff,
        crc32 = b.getInt(16).toLong() and 0xffffffffL,
        compressedSize = b.getInt(20).toLong() and 0xffffffffL,
        size = b.getInt(24).toLong() and 0xffffffffL,
        headerOffset = b.getInt(42).toLong() and 0xffffffffL,
      )
      at += 46 + nameLength + extra + comment
    }
    return out
  }

  /** Where [entry]'s compressed bytes start, from the first bytes of its local header (at least 30, plus its name), or
   * null when the header isn't that entry's. */
  fun dataStart(header: ByteArray, entry: Entry): Long? {
    if (header.size < 30) return null
    val b = le(header, 0, 30)
    if (b.getInt(0) != 0x04034b50) return null
    if ((b.getShort(8).toInt() and 0xffff) != entry.method) return null
    val nameLength = b.getShort(26).toInt() and 0xffff
    val extra = b.getShort(28).toInt() and 0xffff
    if (header.size < 30 + nameLength || String(header, 30, nameLength, Charsets.UTF_8) != entry.name) return null
    return entry.headerOffset + 30 + nameLength + extra
  }

  /** The longest local header to ask for: 30 bytes, the name, and room for an extra field. */
  fun headerLength(entry: Entry) = 30 + entry.name.toByteArray(Charsets.UTF_8).size + 1024

  /** Whether a 206 reply's Content-Range is exactly bytes [from]..[to] of an archive of [zipSize] bytes. */
  fun ranged(contentRange: String?, from: Long, to: Long, zipSize: Long) = contentRange == "bytes $from-$to/$zipSize"
}
