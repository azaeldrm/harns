package dev.azaeldrm.harns.voice

import java.io.ByteArrayOutputStream
import java.net.URL
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The NPU encoder's pin, reading a zip's directory, the phones it runs on, and its download as Settings shows it. */
class DownloadPinsTest {
  private val enc = EncoderPin.whisperNpu

  @Test fun pinsQualcommsReleaseByAddressSizeAndHashes() {
    assertEquals("https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/whisper_large_v3_turbo_quantized/releases/v0.68.0/whisper_large_v3_turbo_quantized-precompiled_qnn_onnx-w8a16-qualcomm_snapdragon_8gen3.zip", enc.url)
    assertEquals(823_721_740L, enc.zipSize)
    assertEquals(listOf("encoder.onnx", "encoder.bin"), enc.files.map { it.file })
    assertEquals(686_117_164L, enc.size)
    assertEquals(562_864_255L, enc.download)
    assertTrue(enc.files.all { it.sha256.length == 64 && it.sha256 == it.sha256.lowercase() })
    assertEquals("whisper-npu-encoder-716f9505c9403eaa", enc.folderName)
    assertEquals("whisper-npu-encoder-716f9505c9403eaa.part", enc.partName)
    assertEquals(enc.size, ModelPin.whisperNpu.size)
    assertEquals(ModelPin.whisperNpu, ModelPin.named("whisperNpu"))
    assertEquals(listOf(ModelPin.whisper, ModelPin.nano, ModelPin.whisperSmall), ModelPin.files)
  }

  @Test fun theEncoderComesOnlyFromQualcommsHostAndTheModelsOnlyFromHuggingFace() {
    assertTrue(enc.allowed(URL(enc.url)))
    assertFalse(enc.allowed(URL("http://qaihub-public-assets.s3.us-west-2.amazonaws.com/x.zip")))
    assertFalse(enc.allowed(URL("https://huggingface.co/x")))
    assertFalse(enc.allowed(URL("https://qaihub-public-assets.s3.us-west-2.amazonaws.com.evil.com/x")))
    assertFalse(enc.allowed(URL("https://u@qaihub-public-assets.s3.us-west-2.amazonaws.com/x")))
    assertFalse(ModelPin.allowed(URL(enc.url)))
  }

  @Test fun leftoversDropAnOldEncoderButKeepTheCurrentOneAndItsHalfDownload() {
    val names = listOf(enc.folderName, enc.partName, "whisper-npu-encoder-00000000aaaaaaaa", "whisper-npu-encoder-00000000aaaaaaaa.part", ModelPin.whisper.fileName, "opencl-kernels")
    assertEquals(listOf("whisper-npu-encoder-00000000aaaaaaaa", "whisper-npu-encoder-00000000aaaaaaaa.part"), ModelPin.leftovers(names))
  }

  @Test fun runsOnlyOnTheSnapdragon8Gen3() {
    assertTrue(ModelPin.npuSupported(listOf("arm64-v8a"), "SM8650", "pineapple"))
    assertTrue(ModelPin.npuSupported(listOf("arm64-v8a"), "SM8650-AC", null))
    assertTrue(ModelPin.npuSupported(listOf("arm64-v8a"), null, "pineapple"))
    assertFalse(ModelPin.npuSupported(listOf("arm64-v8a"), "SM8750", "sun"))
    assertFalse(ModelPin.npuSupported(listOf("arm64-v8a"), "Tensor G4", "caiman"))
    assertFalse(ModelPin.npuSupported(listOf("x86_64"), "SM8650", "pineapple"))
  }

  /** A small zip like Qualcomm's: deflated entries in a folder, a decoder beside the encoder. */
  private fun zip(vararg files: Pair<String, ByteArray>, comment: String? = null): ByteArray {
    val out = ByteArrayOutputStream()
    ZipOutputStream(out).use { z ->
      comment?.let(z::setComment)
      for ((name, bytes) in files) { z.putNextEntry(ZipEntry(name)); z.write(bytes); z.closeEntry() }
    }
    return out.toByteArray()
  }
  private val onnx = ByteArray(4000) { (it % 7).toByte() }
  private val bin = ByteArray(20_000) { (it * 31 % 251).toByte() }
  private fun tail(z: ByteArray) = z.copyOfRange(maxOf(0, z.size - Zip.TAIL), z.size)

  @Test fun readsTheDirectoryAndFindsEachEntrysCompressedBytes() {
    for (comment in listOf(null, "a comment with PK\u0005\u0006 inside")) {
      val z = zip("m/decoder.bin" to ByteArray(9000), "m/encoder.onnx" to onnx, "m/encoder.bin" to bin, comment = comment)
      val d = Zip.directory(tail(z), z.size.toLong())!!
      val entries = Zip.entries(z.copyOfRange(d.offset.toInt(), (d.offset + d.size).toInt()), d.count)!!
      assertEquals(listOf("m/decoder.bin", "m/encoder.onnx", "m/encoder.bin"), entries.map { it.name })
      val e = entries[2]
      assertEquals(8, e.method)
      assertEquals(bin.size.toLong(), e.size)
      assertEquals(CRC32().apply { update(bin) }.value, e.crc32)
      val header = z.copyOfRange(e.headerOffset.toInt(), minOf(z.size, e.headerOffset.toInt() + Zip.headerLength(e)))
      val start = Zip.dataStart(header, e)!!.toInt()
      val inflated = java.util.zip.InflaterInputStream(z.copyOfRange(start, start + e.compressedSize.toInt()).inputStream(), java.util.zip.Inflater(true)).readBytes()
      assertTrue(inflated.contentEquals(bin))
      // another entry's header isn't this one's
      assertNull(Zip.dataStart(z.copyOfRange(entries[1].headerOffset.toInt(), z.size), e))
    }
  }

  @Test fun notAZipOrACutOffDirectoryIsNothing() {
    assertNull(Zip.directory(ByteArray(100), 100))
    val z = zip("m/encoder.onnx" to onnx)
    val d = Zip.directory(tail(z), z.size.toLong())!!
    assertNull(Zip.entries(z.copyOfRange(d.offset.toInt(), (d.offset + d.size / 2).toInt()), d.count))
    // a tail that says the archive is shorter than its directory: a different file
    assertNull(Zip.directory(tail(z), 50))
  }

  @Test fun theArchiveMustHoldExactlyThePinnedEntries() {
    val e = { name: String, size: Long, crc: Long -> Zip.Entry(name, 8, crc, 0, size, 0) }
    val good = enc.files.map { Zip.Entry(it.entry, 8, it.crc32, it.compressedSize, it.size, 100) }
    assertEquals(enc.files, enc.locate(good + e("x/decoder.bin", 1, 1))!!.map { it.first })
    assertNull(enc.locate(good.take(1)))                                         // moved or missing
    assertNull(enc.locate(good.map { if (it.name.endsWith("bin")) it.copy(crc32 = 1) else it }))   // changed
    assertNull(enc.locate(good.map { it.copy(method = 0) }))                    // stored differently
    assertNull(enc.locate(good + good.last()))                                  // two of them
  }

  @Test fun aReplyMustBeTheExactRangeOfAnArchiveOfThePinnedSize() {
    assertTrue(Zip.ranged("bytes 10-19/823721740", 10, 19, 823_721_740))
    assertFalse(Zip.ranged("bytes 10-19/823721741", 10, 19, 823_721_740))
    assertFalse(Zip.ranged("bytes 0-19/823721740", 10, 19, 823_721_740))
    assertFalse(Zip.ranged(null, 10, 19, 823_721_740))
  }

  @Test fun anUnpackedFileMustMatchItsSizeAndHash() {
    val f = ZipFilePin("a", "a", 1, 3, 0, ModelPin.hex(java.security.MessageDigest.getInstance("SHA-256").digest("abc".toByteArray())))
    assertTrue(f.matches(3, java.security.MessageDigest.getInstance("SHA-256").digest("abc".toByteArray())))
    assertFalse(f.matches(3, java.security.MessageDigest.getInstance("SHA-256").digest("abd".toByteArray())))
    assertFalse(f.matches(4, java.security.MessageDigest.getInstance("SHA-256").digest("abc".toByteArray())))
  }

  @Test fun progressStaysUnder100UntilEverythingIsUnpacked() {
    assertEquals(0, enc.percent(0))
    assertEquals(50, enc.percent(enc.download / 2 + 1))
    assertEquals(99, enc.percent(enc.download))
  }

  // ─── Whisper on the NPU as one download in Settings ───
  private val w = ModelPin.whisper.size
  private val e = enc.size
  private fun s(status: String, bytes: Long, size: Long, problem: String? = null, needs: String? = null) = Shown(status, problem, bytes, size, needs)

  @Test fun withWhisperMissingItsFileIsPartOfTheDownload() {
    val shown = Shown.npu(s("absent", 0, e), s("absent", 0, w), true)
    assertEquals(s("absent", 0, e + w), shown)
  }

  @Test fun withWhisperThereOnlyTheEncoderCounts() {
    assertEquals(s("absent", 0, e), Shown.npu(s("absent", 0, e), s("ready", w, w), true))
    assertEquals(s("ready", e, e), Shown.npu(s("ready", e, e), s("ready", w, w), true))
    assertEquals(100, Shown.npu(s("ready", e, e), s("ready", w, w), true).percent)
  }

  @Test fun independentWhisperTransferDoesNotMarkUnstartedNpuAsStarted() {
    assertEquals(s("absent", 0, e + w), Shown.npu(s("absent", 0, e), s("downloading", w / 2, w), true))
    assertEquals(s("absent", 0, e + w), Shown.npu(s("absent", 0, e), s("paused", w / 2, w), true))
    assertEquals(s("absent", 0, e + w), Shown.npu(s("absent", 0, e), s("waiting", 0, w), true))
    assertEquals(s("absent", 0, e + w), Shown.npu(s("absent", 0, e), s("failed", 0, w, "connection"), true))
  }

  @Test fun halfDownloadedIsPausedAndARunningOneIsDownloading() {
    assertEquals("paused", Shown.npu(s("paused", e / 2, e), s("ready", w, w), true).status)
    assertEquals(49, Shown.npu(s("paused", e / 2 - 1000, e), s("ready", w, w), true).percent)
    assertEquals("downloading", Shown.npu(s("paused", 10, e), s("downloading", 100, w), true).status)
    assertEquals("waiting", Shown.npu(s("waiting", 10, e), s("paused", 100, w), true).status)
    assertEquals(110L, Shown.npu(s("waiting", 10, e), s("paused", 100, w), true).bytes)
  }

  @Test fun theEncoderReadyButWhisperDeletedReportsNeedsDependencyInsteadOfPaused() {
    val shown = Shown.npu(s("ready", e, e), s("absent", 0, w), true)
    assertEquals(s("needs", e, w, needs = "whisper"), shown)
    assertEquals(0, shown.percent)
    // Partial Whisper download still reports needs with remaining bytes needed
    val withPartial = Shown.npu(s("ready", e, e), s("paused", 200_000_000L, w), true)
    assertEquals(s("needs", e, w - 200_000_000L, needs = "whisper"), withPartial)
    assertEquals(0, withPartial.percent)
    // Downloading, waiting, or failed Whisper while encoder is ready reflects Whisper's transfer
    val dl = Shown.npu(s("ready", e, e), s("downloading", w / 2, w), true)
    assertEquals(s("downloading", w / 2, w, needs = "whisper"), dl)
    assertEquals(50, dl.percent)
    assertEquals(s("waiting", 0, w, needs = "whisper"), Shown.npu(s("ready", e, e), s("waiting", 0, w), true))
    assertEquals(s("failed", 0, w, "connection", needs = "whisper"), Shown.npu(s("ready", e, e), s("failed", 0, w, "connection"), true))
  }

  @Test fun aFailureShowsTheEncodersReasonFirst() {
    assertEquals(s("failed", 0, e, "unavailable"), Shown.npu(s("failed", 0, e, "unavailable"), s("ready", w, w), true))
    assertEquals("unavailable", Shown.npu(s("failed", 0, e, "unavailable"), s("failed", 5, w, "connection"), true).problem)
    assertEquals("connection", Shown.npu(s("downloading", 5, e), s("failed", 5, w, "connection"), true).problem)
  }

  @Test fun onAnotherPhoneItsNeverMoreThanAbsent() {
    assertEquals(s("absent", 0, e), Shown.npu(s("ready", e, e), s("ready", w, w), false))
  }
}
