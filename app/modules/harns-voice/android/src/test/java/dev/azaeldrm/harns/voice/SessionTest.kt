package dev.azaeldrm.harns.voice

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class SessionTest {
  private class Fake(override val processor: String, var loads: Boolean = true, var oom: Boolean = false) : WhisperLib {
    val events = mutableListOf<String>()
    var heard: ByteArray? = "hello".toByteArray()
    private var next = 0L
    override fun load(file: String, threads: Int): Long { events += "load"; return if (loads) ++next else 0L }
    override fun outOfMemory() = oom
    override fun free(handle: Long) { events += "free $handle" }
    override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray? { events += "transcribe $handle"; return heard }
    override fun abort(job: Long) { events += "abort $job" }
    override fun lastStatus() = "graph_failed"
  }

  private val model = { File("model.gguf") }
  private val gpu = Fake("GPU")
  private val cpu = Fake("CPU")
  private val logs = mutableListOf<String>()
  private val session = Session({ listOf(gpu, cpu) }, { 4 }) { logs += it }
  private fun say(job: Long = 1, current: () -> Long = { job }) = session.transcribe(model, FloatArray(16), null, job, current)

  @Test fun loadsOnTheGpuOnceAndKeepsItForTheNextDictation() {
    assertEquals("hello", say())
    assertEquals("hello", say())
    assertEquals(listOf("load", "transcribe 1", "transcribe 1"), gpu.events)
    assertEquals(listOf<String>(), cpu.events)
    assertEquals(listOf("model on the GPU"), logs)
  }

  @Test fun theCpuTakesTheModelWhenTheGpuCantLoadIt() {
    gpu.loads = false
    assertEquals("hello", say())
    assertEquals(listOf("load", "transcribe 1"), cpu.events)
  }

  @Test fun aFailedTranscriptionFreesTheModelAndTheNextOneLoadsItAgainOnTheGpu() {
    gpu.heard = null
    val e = assertThrows(EngineError::class.java) { say() }
    assertEquals("failed", e.code)
    assertEquals("Transcription failed (graph_failed)", e.message)
    gpu.heard = "again".toByteArray()
    assertEquals("again", say())
    assertEquals(listOf("load", "transcribe 1", "free 1", "load", "transcribe 2"), gpu.events)
    assertEquals(listOf<String>(), cpu.events)
  }

  @Test fun aCancelledTranscriptionGivesNothingAndKeepsTheModel() {
    gpu.heard = null
    assertNull(say(job = 1, current = { 0 }))
    session.abort(1)
    assertEquals(listOf("load", "transcribe 1", "abort 1"), gpu.events)
  }

  @Test fun nothingLoadedMeansNothingToAbortOrFree() {
    session.abort(1)
    session.free()
    assertEquals(listOf<String>(), gpu.events + cpu.events)
  }

  @Test fun noModelFileOrNoEngineThatLoadsItSaysWhy() {
    assertEquals("noModel", assertThrows(EngineError::class.java) { session.transcribe({ null }, FloatArray(1), null, 1) { 1 } }.code)
    gpu.loads = false; cpu.loads = false
    assertEquals("load", assertThrows(EngineError::class.java) { say() }.code)
    cpu.oom = true
    assertEquals("memory", assertThrows(EngineError::class.java) { say() }.code)
  }
}
