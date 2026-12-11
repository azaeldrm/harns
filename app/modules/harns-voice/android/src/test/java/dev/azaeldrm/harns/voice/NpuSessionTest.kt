package dev.azaeldrm.harns.voice

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Whisper on the NPU in a Session: the NPU when it opens, plain Whisper when it doesn't or fails, never a lost recording. */
class NpuSessionTest {
  private class Fake(override val processor: String, val hasNpu: Boolean) : SpeechLib {
    val events = mutableListOf<String>()
    val samples = mutableListOf<Int>()
    var npuOpens = true
    var decoderLoads = true
    /** What transcriptions on an NPU session give, and on a plain one. */
    var npuHeard: ByteArray? = "npu".toByteArray()
    var plainHeard: ByteArray? = "plain".toByteArray()
    private var failedNpu = false
    private var next = 0L
    private val npuHandles = mutableSetOf<Long>()
    override fun load(file: String, threads: Int): Long { events += "load $file"; return ++next }
    override fun loadNpu(file: String, threads: Int, encoderDir: String, libDir: String): Long {
      failedNpu = false
      if (!hasNpu) return 0L
      events += "loadNpu $file $encoderDir $libDir"
      if (!npuOpens) { failedNpu = true; return 0L }
      if (!decoderLoads) return 0L
      return (++next).also { npuHandles += it }
    }
    override fun npuFailed() = failedNpu
    override fun outOfMemory() = false
    override fun free(handle: Long) { events += "free $handle" }
    override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray? {
      events += "transcribe $handle"; samples += count
      return if (handle in npuHandles) npuHeard else plainHeard
    }
    override fun abort(job: Long) { events += "abort $job" }
    override fun lastStatus() = "backend error"
  }

  private val gpu = Fake("GPU", hasNpu = true)
  private val cpu = Fake("CPU", hasNpu = false)
  private val logs = mutableListOf<String>()
  private var encoder: NpuFiles? = NpuFiles("/enc", "/lib")
  private val session = Session({ pin -> if (pin.gpu) listOf(gpu, cpu) else listOf(cpu) }, { 4 }, { encoder }) { logs += it }
  private val npu = ModelPin.whisperNpu
  private val whisperFile = { File("whisper.gguf") }
  private fun say(job: Long = 1, current: () -> Long = { job }) = session.transcribe(npu, whisperFile, FloatArray(16), "harns", job, current)

  @Test fun encodesOnTheNpuWithWhispersFileAndKeepsItLoaded() {
    assertEquals("npu", say())
    assertEquals("npu", say())
    assertFalse(session.fellBack)
    assertEquals("NPU", session.processor)
    assertEquals(listOf("loadNpu whisper.gguf /enc /lib", "transcribe 1", "transcribe 1"), gpu.events)
    assertEquals(listOf("whisperNpu on the NPU and the GPU"), logs)
  }

  @Test fun theNpuNotOpeningLoadsPlainWhisperForTheRestOfTheRun() {
    gpu.npuOpens = false
    assertEquals("plain", say())
    assertTrue(session.fellBack)
    assertEquals("GPU", session.processor)
    session.free()
    assertEquals("plain", say())
    assertTrue(session.fellBack)
    // the NPU is asked once; after that plain Whisper straight away
    assertEquals(1, gpu.events.count { it.startsWith("loadNpu") })
    assertTrue(logs.first().contains("NPU wouldn't open"))
  }

  @Test fun aFailedTranscriptionOnTheNpuRunsTheSameRecordingAsPlainWhisperAndTriesTheNpuNextTime() {
    gpu.npuHeard = null
    assertEquals("plain", say())
    assertTrue(session.fellBack)
    assertEquals(listOf("loadNpu whisper.gguf /enc /lib", "transcribe 1", "free 1", "load whisper.gguf", "transcribe 2"), gpu.events)
    assertEquals(listOf(16, 16), gpu.samples)
    gpu.npuHeard = "npu".toByteArray()
    assertEquals("npu", say())
    assertFalse(session.fellBack)
    assertEquals(listOf("free 2", "loadNpu whisper.gguf /enc /lib", "transcribe 3"), gpu.events.takeLast(3))
  }

  @Test fun whenPlainWhisperFailsTooItSaysSoAndFreesTheModel() {
    gpu.npuHeard = null; gpu.plainHeard = null
    assertEquals("failed", assertThrows(EngineError::class.java) { say() }.code)
    assertEquals(null, session.loaded)
  }

  @Test fun aCancelledTranscriptionOnTheNpuIsNotRunAgain() {
    gpu.npuHeard = null
    assertNull(say(job = 1, current = { if ("transcribe 1" in gpu.events) 0 else 1 }))
    assertEquals(listOf("loadNpu whisper.gguf /enc /lib", "transcribe 1"), gpu.events)
  }

  @Test fun theDecoderNotLoadingWithTheNpuStillGivesPlainWhisper() {
    gpu.decoderLoads = false
    assertEquals("plain", say())
    assertTrue(session.fellBack)
    // not the NPU's fault: the next load asks it again
    session.free(); gpu.decoderLoads = true
    assertEquals("npu", say())
  }

  @Test fun noEncoderOnThePhoneIsNoModel() {
    encoder = null
    assertEquals("noModel", assertThrows(EngineError::class.java) { say() }.code)
    assertEquals(listOf<String>(), gpu.events)
  }

  @Test fun whisperAndWhisperOnTheNpuAreNeverBothInMemory() {
    say()
    assertEquals("plain", session.transcribe(ModelPin.whisper, whisperFile, FloatArray(16), null, 2) { 2 })
    assertFalse(session.fellBack)
    assertEquals(ModelPin.whisper, session.loaded)
    assertEquals(listOf("loadNpu whisper.gguf /enc /lib", "transcribe 1", "free 1", "load whisper.gguf", "transcribe 2"), gpu.events)
  }

  @Test fun whisperOnTheNpuTakesWhispersHints() {
    assertTrue(npu.prompt)
    assertTrue(npu.gpu)
    assertFalse(npu.strict)
  }
}
