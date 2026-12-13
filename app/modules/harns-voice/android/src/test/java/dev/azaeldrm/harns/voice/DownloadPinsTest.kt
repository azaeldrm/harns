package dev.azaeldrm.harns.voice

import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.nio.file.Files
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import javax.net.ssl.X509TrustManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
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

  // ─── Cohere 2B on the NPU: pinned single 30s ONNX window, stripped decoder GGUF, bucket, upgrade reuse and cache key ───

  @Test fun cohere2bIsNotConfiguredWithoutAHostFileAndPinsIts8EncoderFilesAndStrippedDecoder() {
    CohereNpu.configureHost(null)
    val c = CohereNpu.encoder
    assertEquals(CohereNpu.DEFAULT_HOST, CohereNpu.host)
    assertEquals(CohereNpu.DEFAULT_HOST, c.baseUrl)
    assertFalse(c.configured)
    assertFalse(c.allowed(URL(c.urlFor(c.files.first()))))
    assertFalse(ModelPin.allowedFor(ModelPin.cohere2b, URL(ModelPin.cohere2b.url)))
    assertFalse(ModelPin.allowedFor(ModelPin.cohere2b, URL("https://huggingface.co/cohere-transcribe-2.0-decoder-Q8_0.gguf")))

    // Blank / whitespace input stays unconfigured
    CohereNpu.configureHost("   ")
    assertFalse(c.configured)
    assertEquals(CohereNpu.DEFAULT_HOST, CohereNpu.host)

    assertEquals(8, c.files.size)
    // Flat in one folder: 4 bucket graphs (b3 x part0..3) + 4 shared weight files
    assertTrue(c.files.none { "/" in it.file })
    assertEquals(4, c.files.count { it.file.endsWith(".onnx") })
    assertEquals(listOf("b3"), c.files.filter { it.file.endsWith(".onnx") }.map { it.file.substringBefore("_") }.distinct())
    assertEquals(
      listOf("part0.weights.data", "part1.weights.data", "part2.weights.data", "part3.weights.data"),
      c.files.filter { it.file.endsWith(".weights.data") }.map { it.file },
    )
    assertTrue(c.files.all { it.size > 0 && it.sha256.length == 64 && it.sha256 == it.sha256.lowercase() })
    assertTrue(c.folderName.startsWith(CohereNpu.PREFIX))
    assertEquals(2_147_309_952L, c.size)
    assertEquals(c.size, ModelPin.cohere2bNpu.size)
    assertEquals(161_885_440L, ModelPin.cohere2b.size)
    assertEquals(2_309_195_392L, c.size + ModelPin.cohere2b.size)
  }

  @Test fun cohere2bConfiguredHostEnforcesHttpsOnlyAndUpdatesEncoderAndDecoderUrls() {
    val c = CohereNpu.encoder
    try {
      CohereNpu.configureHost("  https://models.example.test/cohere-2b/  ")
      assertEquals("https://models.example.test/cohere-2b", CohereNpu.host)
      assertEquals("https://models.example.test/cohere-2b", c.baseUrl)
      assertEquals("https://models.example.test/cohere-2b/cohere-transcribe-2.0-decoder-Q8_0.gguf", ModelPin.cohere2b.url)
      assertEquals("https://models.example.test/cohere-2b", ModelPin.cohere2bNpu.url)
      assertTrue(c.configured)
      assertTrue(c.allowed(URL(c.urlFor(c.files.first()))))
      assertTrue(ModelPin.allowedFor(ModelPin.cohere2b, URL(ModelPin.cohere2b.url)))
      assertFalse(ModelPin.allowed(URL(ModelPin.cohere2b.url)))
      // Reject HTTP, non-443 ports, credentials, other hosts, and plain HTTP with a port
      assertFalse(c.allowed(URL("http://models.example.test/cohere-2b/b3_part0.onnx")))
      assertFalse(c.allowed(URL("https://models.example.test:8443/cohere-2b/b3_part0.onnx")))
      assertFalse(c.allowed(URL("https://user@models.example.test/cohere-2b/b3_part0.onnx")))
      assertFalse(c.allowed(URL("https://other.example.test/cohere-2b/b3_part0.onnx")))
      assertFalse(c.allowed(URL("http://box.example.test:18742/b3_part0.onnx")))
      assertFalse(ModelPin.allowedFor(ModelPin.cohere2b, URL("http://models.example.test/cohere-2b/cohere-transcribe-2.0-decoder-Q8_0.gguf")))

      // Configuring an HTTP host (even on a private name) is rejected as not configured
      CohereNpu.configureHost("http://models.example.test/cohere-2b")
      assertFalse(c.configured)
      assertFalse(c.allowed(URL("http://models.example.test/cohere-2b/b3_part0.onnx")))
      CohereNpu.configureHost("http://box.example.test:18742")
      assertFalse(c.configured)
      assertFalse(c.allowed(URL("http://box.example.test:18742/b3_part0.onnx")))
    } finally {
      CohereNpu.configureHost(null)
    }
  }

  @Test fun cohereUpgradeReusesVerifiedSharedWeightsAndDropsOldGraphsAndCaches() {
    val sha = { bytes: ByteArray -> ModelPin.hex(MessageDigest.getInstance("SHA-256").digest(bytes)) }
    val w0 = "shared-weights-0".toByteArray()
    val w1 = "shared-weights-1".toByteArray()
    val w2 = "shared-weights-2".toByteArray()
    val w3 = "shared-weights-3".toByteArray()
    val b3 = "graph-30s".toByteArray()
    val newPin = DirectEncoderPin(
      name = CohereNpu.PREFIX.removeSuffix("-"),
      baseUrl = "https://models.example.test/cohere-2b",
      files = listOf(
        DirectFilePin("b3_part0.onnx", b3.size.toLong(), sha(b3)),
        DirectFilePin("part0.weights.data", w0.size.toLong(), sha(w0)),
        DirectFilePin("part1.weights.data", w1.size.toLong(), sha(w1)),
        DirectFilePin("part2.weights.data", w2.size.toLong(), sha(w2)),
        DirectFilePin("part3.weights.data", w3.size.toLong(), sha(w3)),
      ),
    )
    val root = Files.createTempDirectory("cohere-upgrade-test").toFile()
    try {
      // Simulate an existing 20s/35s install: old encoder folder (b1/b2 + shared weights), old compiled cache, decoder GGUF
      val oldEnc = File(root, "cohere-npu-encoder-0000000000000001").apply { mkdirs() }
      File(oldEnc, "b1_part0.onnx").writeBytes("old-20s".toByteArray())
      File(oldEnc, "b2_part0.onnx").writeBytes("old-35s".toByteArray())
      File(oldEnc, "part0.weights.data").writeBytes(w0)
      File(oldEnc, "part1.weights.data").writeBytes(w1)
      File(oldEnc, "part2.weights.data").writeBytes(w2)
      File(oldEnc, "part3.weights.data").writeBytes("corrupted-3-xxxx".toByteArray()) // same size, wrong SHA-256
      val oldCache = File(root, "cohere-npu-ctx-0000000000000001").apply { mkdirs() }
      File(oldCache, "b1.bin").writeBytes("compiled-20s".toByteArray())
      val decoder = File(root, ModelPin.cohere2b.fileName).apply { writeBytes("decoder-gguf".toByteArray()) }
      // Resumable partial graph already started in the new staging folder
      val staging = File(root, newPin.partName).apply { mkdirs() }
      val partialGraph = File(staging, "b3_part0.onnx.part").apply { writeBytes("gra".toByteArray()) }

      val moved = newPin.migrateReusable(root)
      assertEquals(3, moved) // w0, w1, w2 migrated; corrupted w3 rejected

      // Shared verified weights moved intact into staging; resumable partial graph preserved
      assertTrue(File(staging, "part0.weights.data").readBytes().contentEquals(w0))
      assertTrue(File(staging, "part1.weights.data").readBytes().contentEquals(w1))
      assertTrue(File(staging, "part2.weights.data").readBytes().contentEquals(w2))
      assertFalse(File(staging, "part3.weights.data").exists())
      assertFalse(File(staging, "b1_part0.onnx").exists())
      assertFalse(File(staging, "b2_part0.onnx").exists())
      assertTrue(partialGraph.readBytes().contentEquals("gra".toByteArray()))

      // Leftovers cleanup removes old b1/b2 folder and old 20s/35s compiled cache without touching decoder GGUF or staging
      val newCache = CohereNpu.cacheDirName(newPin.key, CohereNpu.QNN_RUNTIME_VERSION, CohereNpu.ORT_VERSION, "fp")
      val leftovers = ModelPin.leftovers(root.list()?.toList().orEmpty(), keepCacheDir = newCache)
      assertTrue(oldEnc.name in leftovers)
      assertTrue(oldCache.name in leftovers)
      assertFalse(decoder.name in leftovers)
      // Simulate real pin leftovers check with the real CohereNpu.encoder staging folder
      val realStaging = File(root, CohereNpu.encoder.partName).apply { mkdirs() }
      assertFalse(realStaging.name in ModelPin.leftovers(root.list()?.toList().orEmpty(), keepCacheDir = newCache))
      leftovers.filter { it != staging.name }.forEach { File(root, it).deleteRecursively() }
      assertFalse(oldEnc.exists())
      assertFalse(oldCache.exists())
      assertTrue(decoder.isFile && decoder.readBytes().contentEquals("decoder-gguf".toByteArray()))
      assertTrue(File(staging, "part0.weights.data").isFile)
      assertTrue(partialGraph.isFile)
    } finally {
      root.deleteRecursively()
    }
  }

  @Test fun coherePinUpdateIsUpdateNotPausedWhileInterruptedDownloadIsPaused() {
    val sha = { bytes: ByteArray -> ModelPin.hex(MessageDigest.getInstance("SHA-256").digest(bytes)) }
    val w0 = "shared-weights-0".toByteArray()
    val b3 = "graph-30s".toByteArray()
    val pin = DirectEncoderPin(
      name = CohereNpu.PREFIX.removeSuffix("-"),
      baseUrl = "https://models.example.test/cohere-2b",
      files = listOf(
        DirectFilePin("b3_part0.onnx", b3.size.toLong(), sha(b3)),
        DirectFilePin("part0.weights.data", w0.size.toLong(), sha(w0)),
      ),
    )
    val root = Files.createTempDirectory("cohere-update-vs-paused").toFile()
    try {
      // 1. Migrated from previous pin: big weights complete, new graph never started -> honest Update (not Paused)
      val oldEnc = File(root, "cohere-npu-encoder-0000000000000001").apply { mkdirs() }
      File(oldEnc, "part0.weights.data").writeBytes(w0)
      assertEquals(1, pin.migrateReusable(root))
      val staging = File(root, pin.partName)
      assertTrue(pin.isPendingUpdate(staging))

      val encBytes = 2_138_988_032L
      val encSize = CohereNpu.encoder.size
      val decSize = ModelPin.cohere2b.size
      val shownUpdate = Shown.npu(
        s("update", encBytes, encSize),
        s("ready", decSize, decSize),
        supported = true,
        includeDecoderAlways = true,
      )
      assertEquals(s("update", encBytes + decSize, encSize - encBytes), shownUpdate)
      assertEquals(8_321_920L, shownUpdate.size)
      assertEquals(0, shownUpdate.percent)

      // 2. Once downloading starts and gets interrupted mid-file (.part exists / marker cleared) -> genuinely Paused
      File(staging, "b3_part0.onnx.part").writeBytes("gra".toByteArray())
      assertFalse(pin.isPendingUpdate(staging))
      File(staging, DirectEncoderPin.MIGRATED_MARKER).delete()
      assertFalse(pin.isPendingUpdate(staging))
      val shownPaused = Shown.npu(
        s("paused", encBytes + 1_000_000L, encSize),
        s("ready", decSize, decSize),
        supported = true,
        includeDecoderAlways = true,
      )
      assertEquals("paused", shownPaused.status)

      // 3. Fresh download interrupted right on a clean file boundary (no .part, never migrated) -> still Paused
      File(staging, "b3_part0.onnx.part").delete()
      assertFalse(pin.isPendingUpdate(staging))
    } finally {
      root.deleteRecursively()
    }
  }

  @Test fun directEncoderHostAllowlistEnforcesHttpsOnly() {
    val f = DirectFilePin("b3_part0.onnx", 10L, "a".repeat(64))
    val placeholder = DirectEncoderPin("cohere-npu-encoder", "https://placeholder.invalid/cohere", listOf(f))
    assertFalse(placeholder.configured)
    assertFalse(placeholder.allowed(URL(placeholder.urlFor(f))))
    val hf = DirectEncoderPin("cohere-npu-encoder", "https://huggingface.co/owner/repo/resolve/abc", listOf(f))
    assertTrue(hf.configured)
    assertTrue(hf.allowed(URL(hf.urlFor(f))))
    assertTrue(hf.allowed(URL("https://us.aws.cdn.hf.co/xet/b3_part0.onnx")))
    assertFalse(hf.allowed(URL("http://huggingface.co/owner/repo/resolve/abc/b3_part0.onnx")))
    assertFalse(hf.allowed(URL("https://evil.example/b3_part0.onnx")))
    val custom = DirectEncoderPin("cohere-npu-encoder", "https://models.example.test/cohere", listOf(f))
    assertTrue(custom.configured)
    assertTrue(custom.allowed(URL("https://models.example.test/cohere/b3_part0.onnx")))
    assertFalse(custom.allowed(URL("http://models.example.test/cohere/b3_part0.onnx")))
    assertFalse(custom.allowed(URL("https://huggingface.co/b3_part0.onnx")))
    assertFalse(DirectEncoderPin("cohere-npu-encoder", "http://models.example.test/cohere", listOf(f)).configured)
    assertFalse(DirectEncoderPin("cohere-npu-encoder", "http://box.example.test:18742", listOf(f)).configured)
    assertTrue(custom.resumes("bytes 5-9/10", 5, 10))
    assertFalse(custom.resumes("bytes 0-9/10", 5, 10))
  }

  @Test fun modelTlsUsesDefaultWithoutUserCasAndFallsBackOnlyToCombinedTrustManager() {
    assertNull(ModelTls.socketFactory(emptyList()))
    fun stub(accept: Boolean, label: String, onCall: () -> Unit = {}): X509TrustManager = object : X509TrustManager {
      override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
      override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        onCall()
        if (!accept) throw CertificateException(label)
      }
      override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }
    var fallbackCalls = 0
    val systemOk = ModelTls.combine(stub(true, "sys"), stub(true, "fb") { fallbackCalls++ }, emptyList())
    systemOk.checkServerTrusted(emptyArray(), "RSA")
    assertEquals(0, fallbackCalls)

    val userAccepted = ModelTls.combine(stub(false, "sys"), stub(true, "fb") { fallbackCalls++ }, emptyList())
    userAccepted.checkServerTrusted(emptyArray(), "RSA")
    assertEquals(1, fallbackCalls)

    val bothRejected = ModelTls.combine(stub(false, "sys-reject"), stub(false, "fb-reject") { fallbackCalls++ }, emptyList())
    try {
      bothRejected.checkServerTrusted(emptyArray(), "RSA")
      fail("expected CertificateException when both system and user trust managers reject")
    } catch (e: CertificateException) {
      assertEquals("sys-reject", e.message)
      assertNotNull(bothRejected.acceptedIssuers)
    }
    assertEquals(2, fallbackCalls)
  }

  @Test fun cohereBucketsPickSingle30sWindow() {
    assertEquals(listOf("b3"), CohereBucket.entries.map { it.prefix })
    assertEquals(CohereBucket.B30S, CohereBucket.choose(1))
    assertEquals(CohereBucket.B30S, CohereBucket.choose(2001))
    assertEquals(CohereBucket.B30S, CohereBucket.choose(3001))
    assertNull(CohereBucket.choose(3002))
    assertNull(CohereBucket.choose(0))
  }

  @Test fun wavEncodePcm16RoundTripsThroughWavSamples() {
    val src = floatArrayOf(0f, 0.5f, -0.5f, 1f, -1f)
    val wav = Wav.encodePcm16(src)
    val dst = Wav.samples(wav)
    assertEquals(src.size, dst.size)
    for (i in src.indices) assertEquals(src[i], dst[i], 0.001f)
  }

  @Test fun cohereCacheDirInvalidatesOnPinRuntimeOrOsChangeAndLeftoversCleanOldCaches() {
    val a = CohereNpu.cacheDirName("pin1", "2.50.0", "1.29.0", "fp1")
    val b = CohereNpu.cacheDirName("pin2", "2.50.0", "1.29.0", "fp1")
    val c = CohereNpu.cacheDirName("pin1", "2.52.0", "1.29.0", "fp1")
    val d = CohereNpu.cacheDirName("pin1", "2.50.0", "1.30.0", "fp1")
    val f = CohereNpu.cacheDirName("pin1", "2.50.0", "1.29.0", "fp2")
    assertEquals(5, setOf(a, b, c, d, f).size)
    assertTrue(a.startsWith(CohereNpu.CACHE_PREFIX))
    val names = listOf(
      CohereNpu.encoder.folderName,
      CohereNpu.encoder.partName,
      ModelPin.cohere2b.fileName,
      a,
      b,
      "cohere-npu-encoder-0000000000000000",
    )
    assertEquals(listOf(b, "cohere-npu-encoder-0000000000000000"), ModelPin.leftovers(names, keepCacheDir = a))
  }

  @Test fun contextsCompiledBeforeFinalizationMode3AreNotReadAndAreDeletedAtStart() {
    // the folders earlier builds made with mode 2, which their names didn't include: with QNN 2.50.0, then 2.52.0
    fun before(qnn: String) = CohereNpu.CACHE_PREFIX + ModelPin.hex(MessageDigest.getInstance("SHA-256")
      .digest("${CohereNpu.encoder.key}|$qnn|${CohereNpu.ORT_VERSION}|fp".toByteArray())).take(16)
    val old = listOf(before("2.50.0"), before("2.52.0"))
    val current = CohereNpu.cacheDirName(CohereNpu.encoder.key, CohereNpu.QNN_RUNTIME_VERSION, CohereNpu.ORT_VERSION, "fp")
    val root = Files.createTempDirectory("cohere-old-contexts").toFile()
    try {
      for (name in old + current) File(root, "$name/b3").apply { mkdirs() }.let { File(it, ".ready").writeText("ok") }
      val leftovers = ModelPin.leftovers(root.list()?.toList().orEmpty(), keepCacheDir = current)
      assertEquals(old.sorted(), leftovers.sorted())
      leftovers.forEach { File(root, it).deleteRecursively() } // as HarnsVoiceModule does at start
      assertEquals(listOf(current), root.list()?.toList())
    } finally {
      root.deleteRecursively()
    }
  }

  @Test fun prepareWantsRoomForTheContextsItHasStillToWrite() {
    assertNull(CohereNpu.lacksSpaceToPrepare(CohereNpu.PREPARE_BYTES, 0))
    assertEquals("needs 2.9 GB free", CohereNpu.lacksSpaceToPrepare(CohereNpu.PREPARE_BYTES - 1, 0))
    assertNull(CohereNpu.lacksSpaceToPrepare(800_000_000, 2_100_000_000)) // an interrupted run's parts are kept
    assertEquals("needs 0.8 GB free", CohereNpu.lacksSpaceToPrepare(100_000_000, 2_100_000_000))
  }

  @Test fun cohere2bNpuAlwaysIncludesOwnedDecoderInShownSize() {
    val encSize = CohereNpu.encoder.size
    val decSize = ModelPin.cohere2b.size
    val ready = Shown.npu(s("ready", encSize, encSize), s("ready", decSize, decSize), supported = true, includeDecoderAlways = true)
    assertEquals(s("ready", encSize + decSize, encSize + decSize), ready)
    assertEquals(100, ready.percent)
  }
}
