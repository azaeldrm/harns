package dev.azaeldrm.harns.voice

import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelPinTest {
  private val pin = ModelPin.whisper
  private fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)

  @Test fun pinsWhisperSmallForCpuOnlyPhonesByRevisionSizeAndHash() {
    val small = ModelPin.whisperSmall
    assertTrue(small.url.startsWith("https://huggingface.co/handy-computer/whisper-small-gguf/resolve/4afdc7942ecf1997f359deae48a63506b062eac4/"))
    assertTrue(small.url.endsWith("/whisper-small-Q8_0.gguf"))
    assertEquals(269_751_136L, small.size)
    assertEquals("9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860", small.sha256)
    assertEquals(270, small.megabytes)
    assertFalse(small.gpu)
    assertTrue(ModelPin.allowed(URL(small.url)))
  }

  @Test fun pinsCohereNanoOnTheCpuWithoutHintsByRevisionSizeAndHash() {
    val nano = ModelPin.nano
    assertEquals("https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q8_0.gguf", nano.url)
    assertTrue(ModelPin.allowed(URL(nano.url)))
    assertEquals(527_797_280L, nano.size)
    assertEquals("2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89", nano.sha256)
    assertFalse(nano.gpu)
    assertFalse(nano.prompt)
    assertTrue(nano.strict)
  }

  @Test fun onlyQualcommAndIntelGpusCanRunGgmlsOpenclKernels() {
    assertTrue(ModelPin.gpuSupported("Qualcomm"))
    assertTrue(ModelPin.gpuSupported(" qualcomm "))
    assertTrue(ModelPin.gpuSupported("Qualcomm Technologies, Inc."))
    assertTrue(ModelPin.gpuSupported("QTI"))
    assertTrue(ModelPin.gpuSupported("Intel"))
    assertTrue(ModelPin.gpuSupported("Intel Corporation"))
    assertFalse(ModelPin.gpuSupported("MediaTek"))
    assertFalse(ModelPin.gpuSupported("Mali"))
    assertFalse(ModelPin.gpuSupported(""))
    assertFalse(ModelPin.gpuSupported(null))
  }

  @Test fun anNpuCapablePhoneNeedsTheGpuEngineEvenWhenItsManufacturerNameIsUnknown() {
    // Whisper on the NPU loads through the GPU library's loadNpu; without it the NPU falls back to the CPU
    assertTrue(ModelPin.gpuEngineUsable("QTI", npu = true))
    assertTrue(ModelPin.gpuEngineUsable(null, npu = true))
    assertTrue(ModelPin.gpuEngineUsable("Qualcomm Technologies, Inc.", npu = false))
    assertFalse(ModelPin.gpuEngineUsable("MediaTek", npu = false))
    assertFalse(ModelPin.gpuEngineUsable(null, npu = false))
  }

  @Test fun pinsWhisperByRevisionSizeAndHash() {
    assertTrue(pin.url.startsWith("https://huggingface.co/handy-computer/whisper-large-v3-turbo-gguf/resolve/18ada752005f5fddef499256f9a458d0b37a203a/"))
    assertTrue(pin.url.endsWith("/whisper-large-v3-turbo-Q8_0.gguf"))
    assertEquals(886_381_728L, pin.size)
    assertEquals(64, pin.sha256.length)
    assertEquals(886, pin.megabytes)
    // the file's name carries the hash, so a new pin never reads an old file
    assertTrue(pin.fileName.contains(pin.sha256.take(16)))
  }

  @Test fun whispersFileKeepsItsNameSoADownloadFromBeforeNanoIsStillRead() {
    assertEquals("whisper-large-v3-turbo-q8_0-257aa7ec9121c22c.gguf", pin.fileName)
    assertEquals("whisper-large-v3-turbo-q8_0-257aa7ec9121c22c.part", pin.partName)
  }

  @Test fun eachModelHasItsOwnNameAndFiles() {
    assertEquals(pin, ModelPin.named("whisper"))
    assertEquals(ModelPin.whisperNpu, ModelPin.named("whisperNpu"))
    assertEquals(ModelPin.whisperSmall, ModelPin.named("whisperSmall"))
    assertEquals(ModelPin.nano, ModelPin.named("nano"))
    assertEquals(ModelPin.cohere2bNpu, ModelPin.named("cohere2bNpu"))
    assertEquals(null, ModelPin.named("cohere2b")) // internal backing GGUF, not a standalone user model
    assertEquals(null, ModelPin.named("phone"))
    assertEquals(ModelPin.stored.size * 2, ModelPin.stored.flatMap { listOf(it.fileName, it.partName) }.distinct().size)
    assertEquals(listOf("whisper-npu-encoder-716f9505c9403eaa", "whisper-npu-encoder-716f9505c9403eaa.part"), ModelPin.whisperNpu.let { listOf(it.fileName, it.partName) })
  }

  @Test fun leftoverModelFilesDropRemovedNanoFilesAndOldPinsWhileKeepingWhisper() {
    val nanoFile = "cohere-transcribe-2.0-nano-q8_0-2afb16bce03e75f2.gguf"
    val nanoPart = "cohere-transcribe-2.0-nano-q8_0-2afb16bce03e75f2.part"
    val nanoTmp = "cohere-transcribe-2.0-nano-q8_0-2afb16bce03e75f2.tmp"
    val names = listOf(pin.fileName, pin.partName, ModelPin.whisperNpu.fileName, ModelPin.whisperNpu.partName,
      nanoFile, nanoPart, nanoTmp, "cohere-transcribe-2.0-nano-q4_k_m-96685bb54510d43e.gguf",
      "whisper-large-v3-turbo-q5_k_m-06fc9923c09fb3ae.gguf", "whisper-large-v3-turbo-q5_k_m-06fc9923c09fb3ae.part",
      "opencl-kernels", "notes.gguf")
    assertEquals(listOf(nanoTmp, "cohere-transcribe-2.0-nano-q4_k_m-96685bb54510d43e.gguf",
      "whisper-large-v3-turbo-q5_k_m-06fc9923c09fb3ae.gguf", "whisper-large-v3-turbo-q5_k_m-06fc9923c09fb3ae.part"),
      ModelPin.leftovers(names))
  }

  @Test fun leftoversKeepCohereNanoAndCohere2bBesideEachOther() {
    val kept = listOf(ModelPin.nano, ModelPin.cohere2b, ModelPin.cohere2bNpu).flatMap { listOf(it.fileName, it.partName) } + "cohere-npu-ctx-1234"
    assertEquals(listOf<String>(), ModelPin.leftovers(kept, "cohere-npu-ctx-1234"))
  }

  @Test fun aRecordingIsCutEarlyUnlessItsEncoderRunsOnTheCpu() {
    assertFalse(ModelPin.encodesOnCpu(ModelPin.cohere2bNpu, gpuUsable = true)) // its decoder is on the CPU
    assertFalse(ModelPin.encodesOnCpu(ModelPin.whisperNpu, gpuUsable = true))
    assertFalse(ModelPin.encodesOnCpu(pin, gpuUsable = true))
    assertTrue(ModelPin.encodesOnCpu(pin, gpuUsable = false))
    assertTrue(ModelPin.encodesOnCpu(ModelPin.nano, gpuUsable = true))
    assertTrue(ModelPin.encodesOnCpu(ModelPin.whisperSmall, gpuUsable = true))
  }

  @Test fun aFileMatchesOnlyWithItsSizeAndHash() {
    val data = "speech".toByteArray()
    val small = ModelPin("t", gpu = false, prompt = false, strict = false, "t", data.size.toLong(), ModelPin.hex(sha(data)).uppercase(), "https://huggingface.co/x")
    assertTrue(small.matches(data.size.toLong(), sha(data)))
    assertFalse(small.matches(data.size.toLong() + 1, sha(data)))
    assertFalse(small.matches(data.size.toLong(), sha("speecH".toByteArray())))
  }

  @Test fun progressStaysUnder100UntilChecked() {
    assertEquals(0, pin.percent(0))
    assertEquals(50, pin.percent(pin.size / 2))
    assertEquals(99, pin.percent(pin.size))
    assertEquals(99, pin.percent(pin.size + 10))
  }

  @Test fun aResumeMustContinueAtTheRightByte() {
    assertTrue(pin.resumes("bytes 100-${pin.size - 1}/${pin.size}", 100))
    assertFalse(pin.resumes("bytes 0-${pin.size - 1}/${pin.size}", 100))
    assertFalse(pin.resumes(null, 100))
  }

  @Test fun downloadsOnlyFromHuggingFaceOverHttps() {
    assertTrue(ModelPin.allowed(URL(pin.url)))
    assertTrue(ModelPin.allowed(URL("https://us.aws.cdn.hf.co/xet-bridge-us/abc")))
    assertTrue(ModelPin.allowed(URL("https://cas-bridge.xethub.hf.co/x")))
    assertFalse(ModelPin.allowed(URL("http://huggingface.co/x")))
    assertFalse(ModelPin.allowed(URL("https://huggingface.co.evil.com/x")))
    assertFalse(ModelPin.allowed(URL("https://user@huggingface.co/x")))
    assertFalse(ModelPin.allowed(URL("https://huggingface.co:8443/x")))
  }

  @Test fun waitsForWifiOnlyOnAMeteredNetworkUnlessMobileDataWasChosen() {
    assertTrue(ModelPin.waitsForWifi(mobileDataChosen = false, unmetered = false))
    assertFalse(ModelPin.waitsForWifi(mobileDataChosen = true, unmetered = false))
    assertFalse(ModelPin.waitsForWifi(mobileDataChosen = false, unmetered = false, allowMobileData = true))
    assertFalse(ModelPin.waitsForWifi(mobileDataChosen = false, unmetered = true))
    assertFalse(ModelPin.waitsForWifi(mobileDataChosen = false, unmetered = null))
  }
}

class AudioTest {
  private fun wav(format: Int, bits: Int, rate: Int, channels: Int, samples: ByteArray): ByteArray {
    val b = ByteBuffer.allocate(44 + samples.size).order(ByteOrder.LITTLE_ENDIAN)
    b.put("RIFF".toByteArray()).putInt(36 + samples.size).put("WAVE".toByteArray())
    b.put("fmt ".toByteArray()).putInt(16).putShort(format.toShort()).putShort(channels.toShort()).putInt(rate)
      .putInt(rate * channels * bits / 8).putShort((channels * bits / 8).toShort()).putShort(bits.toShort())
    b.put("data".toByteArray()).putInt(samples.size).put(samples)
    return b.array()
  }

  @Test fun readsA16kMonoWav() {
    val pcm = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putShort(16384).putShort(-32768).array()
    assertEquals(listOf(0.5f, -1f), Wav.samples(wav(1, 16, 16_000, 1, pcm)).toList())
    val float = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putFloat(0.25f).array()
    assertEquals(listOf(0.25f), Wav.samples(wav(3, 32, 16_000, 1, float)).toList())
  }

  @Test(expected = IllegalArgumentException::class) fun refusesOtherRates() { Wav.samples(wav(1, 16, 44_100, 1, ByteArray(4))) }
  @Test(expected = IllegalArgumentException::class) fun refusesStereo() { Wav.samples(wav(1, 16, 16_000, 2, ByteArray(4))) }

  @Test fun keepsTheSpeechAndItsMargins() {
    assertEquals(0 until 1000, speechSpan(-1, 0, 1000))
    // speech from 1 s to 2 s of 5 s: 0.3 s before, 0.5 s after
    assertEquals(11_200 until 40_000, speechSpan(16_000, 32_000, 80_000))
  }

  @Test fun aClickIsNotSpeech() {
    val edges = SpeechEdges()
    edges.block(0, 800, voiced = true) // one 50 ms click
    assertEquals(-1, edges.first)
    for (i in 1..4) edges.block(16_000 + i * 800, 800, voiced = true) // 200 ms of voice
    assertEquals(16_800, edges.first)
  }

  @Test fun aRecordingWithNothingSaidIsSilent() {
    val quiet = SpeechEdges()
    for (i in 0 until 160) quiet.block(i * 800, 800, voiced = false) // 8 s of silence
    for (strict in listOf(true, false)) assertEquals(null, quiet.heard(128_000, strict))
    val clicks = SpeechEdges()
    for (i in 0 until 160) clicks.block(i * 800, 800, voiced = i % 40 == 0) // a click every 2 s
    assertEquals(null, clicks.heard(128_000, strict = true))
    assertEquals(0 until 128_000, clicks.heard(128_000, ModelPin.whisper.strict))
  }

  @Test fun speechReachesBothModelsAlike() {
    val edges = SpeechEdges()
    for (i in 0 until 100) edges.block(i * 800, 800, voiced = i in 20 until 40) // 1 s to 2 s of 5 s
    for (pin in ModelPin.all) assertEquals(11_200 until 40_000, edges.heard(80_000, pin.strict))
    assertEquals(null, SpeechEdges().apply { block(0, 3_200, voiced = true) }.heard(3_200, strict = false)) // under 0.25 s
  }

  @Test fun levelRunsFromMinus60dBToFullScale() {
    assertEquals(0f, level(0.0))
    assertEquals(0f, level(0.0005))
    assertEquals(0.5f, level(0.001 * 31.6227766), 0.001f)
    assertEquals(1f, level(1.0))
  }

  @Test fun aModelGetsTheFasterCores() {
    // S24 Ultra: 2 small cores, 5 middle, 1 prime
    assertEquals(6, threadsFor(listOf(2_265_600L, 2_265_600, 2_956_800, 2_956_800, 2_956_800, 3_148_800, 3_148_800, 3_398_400), 8))
    assertEquals(4, threadsFor(listOf(0L, 0, 0, 0, 0, 0, 0, 0), 8))
    assertEquals(2, threadsFor(emptyList(), 2))
  }
}
