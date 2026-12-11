package dev.azaeldrm.harns.voice

import java.io.File
import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.sqrt
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamTest {
  private fun fillTone(buf: ShortArray, startSample: Int, endSample: Int, rms: Double) {
    val amp = (rms * sqrt(2.0) * 32768.0).coerceAtMost(32767.0)
    for (i in startSample until minOf(endSample, buf.size)) {
      buf[i] = (sin(2.0 * PI * 440.0 * i / RATE) * amp).toInt().toShort()
    }
  }

  private fun feedAll(chunker: StreamChunker, pcm: ShortArray, count: Int = pcm.size): List<AudioPiece> {
    val block = RATE / 20 // 50 ms
    val pieces = mutableListOf<AudioPiece>()
    var pos = 0
    while (pos < count) {
      val n = minOf(block, count - pos)
      var energy = 0.0
      for (i in pos until pos + n) {
        val s = pcm[i].toDouble()
        energy += s * s
      }
      val rms = sqrt(energy / n) / 32768.0
      chunker.feed(pcm, pos, n, rms)?.let { pieces += it }
      pos += n
    }
    return pieces
  }

  // ─── StreamChunker tests ───

  @Test fun shortDictationUnder12sTakesExactSingleShotPathAndPreservesSoftEdges() {
    val pcm = ShortArray(RATE * 8)
    // Soft consonant edge at 0.006 RMS (above 0.004 voice threshold, below 0.010 adaptive pause minimum!)
    fillTone(pcm, RATE * 1, RATE * 1 + RATE / 2, rms = 0.006)
    fillTone(pcm, RATE * 1 + RATE / 2, RATE * 5, rms = 0.12)
    fillTone(pcm, RATE * 5, RATE * 5 + RATE / 2, rms = 0.006)

    val chunker = StreamChunker()
    val emitted = feedAll(chunker, pcm)
    assertEquals(0, emitted.size)
    val done = chunker.finish(pcm, strict = true) as StreamChunker.FinishResult.Single

    // Compare byte-for-byte with original SpeechEdges path
    val edges = SpeechEdges()
    val block = RATE / 20
    for (pos in 0 until pcm.size step block) {
      val n = minOf(block, pcm.size - pos)
      var e = 0.0
      for (i in pos until pos + n) { val s = pcm[i].toDouble(); e += s * s }
      edges.block(pos, n, sqrt(e / n) / 32768.0 > 0.004)
    }
    val span = edges.heard(pcm.size, strict = true)!!
    val kept = span.last + 1 - span.first
    val expected = FloatArray(maxOf(kept, MIN_PAD_SAMPLES))
    for (i in 0 until kept) expected[i] = pcm[span.first + i] / 32768f

    assertArrayEquals(expected, done.pcm, 0f)
    assertEquals(kept * 1000L / RATE, done.audioMs)
  }

  @Test fun cpuOnlyChunkerWaitsUntil30sSoSlowCpuDictationHasNoBackgroundPieces() {
    val pcm = ShortArray(RATE * 20)
    fillTone(pcm, RATE, RATE * 8, rms = 0.12)
    // 20 s of speech with pauses: under 12 s this would cut, but the CPU-only chunker keeps one piece at stop
    val chunker = StreamChunker(minMs = 30_000)
    assertTrue(feedAll(chunker, pcm).isEmpty())
    assertTrue(chunker.finish(pcm, strict = false) is StreamChunker.FinishResult.Single)
  }

  @Test fun describeSaysWhyNoBackgroundPieceWasCut() {
    val short = ShortArray(RATE * 8)
    fillTone(short, 0, short.size, 0.08)
    val c1 = StreamChunker()
    assertTrue(feedAll(c1, short).isEmpty())
    c1.finish(short, strict = false)
    assertTrue(c1.describe(), c1.describe().startsWith("no background piece (shorter than 12 s)"))

    val steady = ShortArray(RATE * 25) // speech with no pause at all: nothing until the 30 s safety cut
    fillTone(steady, 0, steady.size, 0.08)
    val c2 = StreamChunker()
    assertTrue(feedAll(c2, steady).isEmpty())
    c2.finish(steady, strict = false)
    assertTrue(c2.describe(), c2.describe().startsWith("no background piece (no pause of 350 ms after 12 s)"))

    val paused = ShortArray(RATE * 20)
    fillTone(paused, 0, RATE * 13, 0.08)
    fillTone(paused, RATE * 13 + RATE / 2, paused.size, 0.08)
    val c3 = StreamChunker()
    assertEquals(1, feedAll(c3, paused).size)
    c3.finish(paused, strict = false)
    assertTrue(c3.describe(), c3.describe().startsWith("background pieces: ") && c3.describe().contains("cuts=1 (pause=1 edge=0)"))
  }

  @Test fun silenceAndClicksEmitNoChunksAndFinishSilent() {
    val quiet = ShortArray(RATE * 15)
    val c1 = StreamChunker()
    assertEquals(0, feedAll(c1, quiet).size)
    assertEquals(StreamChunker.FinishResult.Silent, c1.finish(quiet, strict = false))
    assertEquals(StreamChunker.FinishResult.Silent, c1.finish(quiet, strict = true))

    // Isolated 50 ms clicks every 3 s
    val clicks = ShortArray(RATE * 16)
    for (s in listOf(1, 4, 7, 10, 13)) fillTone(clicks, s * RATE, s * RATE + RATE / 20, rms = 0.2)
    val c2 = StreamChunker()
    assertEquals(0, feedAll(c2, clicks).size)
    assertEquals(StreamChunker.FinishResult.Silent, c2.finish(clicks, strict = true))

    // 32 s of silence followed by 4 s of speech never emits a silent 30 s chunk
    val late = ShortArray(RATE * 36)
    fillTone(late, RATE * 32, RATE * 36, rms = 0.12)
    val c3 = StreamChunker()
    assertEquals(0, feedAll(c3, late).size)
    val done = c3.finish(late, strict = true) as StreamChunker.FinishResult.Single
    assertTrue(done.audioMs in 4_000L..5_000L)
  }

  @Test fun pauseAfter12sCutsCleanlyWithZeroOverlapAndSkipsSilentTail() {
    val pcm = ShortArray(RATE * 20)
    fillTone(pcm, RATE * 0, RATE * 13, rms = 0.10)
    // 0.6 s pause at 13.0..13.6 s -> chunk 0 cuts cleanly around 13.2 s
    fillTone(pcm, RATE * 13 + RATE * 6 / 10, RATE * 18, rms = 0.10)
    // 2 s trailing silence -> tail still has speech (13.6..18.0 s)

    val chunker = StreamChunker()
    val emitted = feedAll(chunker, pcm)
    assertEquals(1, emitted.size)
    assertEquals(CutReason.PAUSE, emitted[0].reason)
    assertFalse(emitted[0].hasOverlap)
    assertTrue(emitted[0].endSample in (RATE * 13)..(RATE * 13 + RATE / 2))

    val done = chunker.finish(pcm, strict = true) as StreamChunker.FinishResult.Streamed
    assertNotNull(done.tail)
    assertEquals(CutReason.STOP, done.tail!!.reason)
    assertFalse(done.tail!!.hasOverlap)
    assertEquals(emitted[0].endSample, done.tail!!.startSample)
  }

  @Test fun trailingPauseRightBeforeStopSkipsEmptyTail() {
    val pcm = ShortArray(RATE * 15)
    fillTone(pcm, 0, RATE * 13, rms = 0.10)
    // 2.0 s silence until stop -> cut fires at ~13.2 s, tail (13.2..15.0 s) is pure silence and skipped!
    val chunker = StreamChunker()
    val emitted = feedAll(chunker, pcm)
    assertEquals(1, emitted.size)
    val done = chunker.finish(pcm, strict = true) as StreamChunker.FinishResult.Streamed
    assertNull(done.tail)
  }

  @Test fun adaptiveNoiseFloorStillDetectsPausesInNoisyRoom() {
    val pcm = ShortArray(RATE * 22)
    // Constant -32 dBFS (~0.025 RMS) background hum throughout, speech at 0.14 RMS, pause at 14.0..14.7 s
    fillTone(pcm, 0, pcm.size, rms = 0.025)
    fillTone(pcm, 0, RATE * 14, rms = 0.14)
    fillTone(pcm, RATE * 14 + RATE * 7 / 10, RATE * 20, rms = 0.14)

    val chunker = StreamChunker()
    val emitted = feedAll(chunker, pcm)
    assertEquals(1, emitted.size)
    assertEquals(CutReason.PAUSE, emitted[0].reason)
    assertTrue("expected cut near 14 s, got ${emitted[0].endSample.toDouble() / RATE}",
      emitted[0].endSample in (RATE * 14)..(RATE * 15))
  }

  @Test fun continuousSpeechHits30sSafetyValveWith1sOverlapAndHandles60sCap() {
    val pcm = ShortArray(CAP_SAMPLES) // exact 60 s cap
    fillTone(pcm, 0, CAP_SAMPLES, rms = 0.12)
    // Put a brief lower-energy dip at 27.5 s (inside [25, 30] search window)
    fillTone(pcm, RATE * 27 + RATE / 2, RATE * 27 + RATE * 7 / 10, rms = 0.02)

    val chunker = StreamChunker()
    val emitted = feedAll(chunker, pcm)
    assertTrue("expected at least 2 edge cuts over 60 s continuous speech", emitted.size >= 2)
    assertEquals(CutReason.EDGE, emitted[0].reason)
    assertFalse(emitted[0].hasOverlap)
    // Cut landed near the lowest-energy dip in [25, 30]
    assertTrue(emitted[0].endSample in (RATE * 27)..(RATE * 28))
    // Second piece starts 1.0 s earlier with hasOverlap = true
    assertEquals(emitted[0].endSample - RATE, emitted[1].startSample)
    assertTrue(emitted[1].hasOverlap)
    assertEquals(CutReason.EDGE, emitted[1].reason)

    val done = chunker.finish(pcm, strict = false) as StreamChunker.FinishResult.Streamed
    assertNotNull(done.tail)
    assertTrue(done.tail!!.hasOverlap)
    assertEquals(CutReason.STOP, done.tail!!.reason)
    assertTrue(done.audioMs in 59_000L..60_000L)
  }

  // ─── Merge tests (overlap + mid-sentence thinking pauses) ───

  @Test fun overlapMergeAlignsSharedWordsAndDropsClippedEdgeWords() {
    assertEquals(
      "replace the inline styles with Tailwind classes and keep the dark mode",
      mergeChunkTexts("replace the inline styles with Tail", "styles with Tailwind classes and keep the dark mode", hasOverlap = true),
    )
    assertEquals(
      "check systemctl status for the service",
      mergeChunkTexts("check systemctl status", "status for the service", hasOverlap = true),
    )
    // Unmatched overlap falls through cleanly without dropping anything
    assertEquals(
      "first sentence. Second sentence.",
      mergeChunkTexts("first sentence.", "Second sentence.", hasOverlap = true),
    )
  }

  @Test fun thinkingPauseMergeFixesStrayPeriodsWrongCapitalsAndBoundaryDuplicates() {
    // Stray period before continuation clause
    assertEquals(
      "Convert the checkpoint to GGUF and quantize it to Q8.",
      mergeChunkTexts("Convert the checkpoint to GGUF.", "And quantize it to Q8.", hasOverlap = false),
    )
    assertEquals(
      "Check systemctl status for the GPU service.",
      mergeChunkTexts("Check systemctl status.", "For the GPU service.", hasOverlap = false),
    )
    assertEquals(
      "The Expo build runs out of memory so build it locally.",
      mergeChunkTexts("The Expo build runs out of memory.", "So build it locally.", hasOverlap = false),
    )
    // Filename before stray period + lowercase continuation
    assertEquals(
      "Add a note to operations.md about the adb install step.",
      mergeChunkTexts("Add a note to operations.md.", "about the adb install step.", hasOverlap = false),
    )
    // No sentence-ending punctuation -> lowercase continuation
    assertEquals(
      "If a component is only used once, don't extract it.",
      mergeChunkTexts("If a component is only used once,", "Don't extract it.", hasOverlap = false),
    )
    assertEquals(
      "when the list is long, and if it does move the work",
      mergeChunkTexts("when the list is long, and if it", "Does move the work", hasOverlap = false),
    )
    // Dangling function word before stray period, preserving ALL-CAPS acronym
    assertEquals(
      "build it locally and upload the APK with EAS.",
      mergeChunkTexts("build it locally and upload the.", "APK with EAS.", hasOverlap = false),
    )
    // Duplicated boundary word across mid-sentence cut
    assertEquals(
      "adds my user to the Docker group, and enables the service at boot.",
      mergeChunkTexts("adds my user to the Docker group, and enables the", "The service at boot.", hasOverlap = false),
    )
    assertEquals(
      "he who offends against one commandment",
      mergeChunkTexts("he who offends against", "Against one commandment", hasOverlap = false),
    )
  }

  @Test fun thinkingPauseMergePreservesRealSentencesQuestionsAcronymsHintsAndPronounI() {
    // Real sentence boundary stays intact
    assertEquals(
      "Move the composer above the keyboard. Convert the checkpoint to GGUF.",
      mergeChunkTexts("Move the composer above the keyboard.", "Convert the checkpoint to GGUF.", hasOverlap = false),
    )
    // Standalone question starting with auxiliary is NOT merged
    assertEquals(
      "Memoize the callback. Is Redis caching the session?",
      mergeChunkTexts("Memoize the callback.", "Is Redis caching the session?", hasOverlap = false),
    )
    // Question mark / exclamation mark at end of prev stays intact
    assertEquals(
      "Does the OpenCL backend support this? The Expo build runs out of memory.",
      mergeChunkTexts("Does the OpenCL backend support this?", "The Expo build runs out of memory.", hasOverlap = false),
    )
    // Protected capitalization: "I", "I'm", acronyms, camelCase/dotted identifiers, and hints
    assertEquals(
      "if it works, I'll push it",
      mergeChunkTexts("if it works,", "I'll push it", hasOverlap = false),
    )
    assertEquals(
      "update ModelPin.kt next",
      mergeChunkTexts("update", "ModelPin.kt next", hasOverlap = false),
    )
    assertEquals(
      "installs Docker and enables it",
      mergeChunkTexts("installs", "Docker and enables it", hasOverlap = false, hints = "Docker, Ansible"),
    )
    // Abbreviations are not stripped
    assertEquals(
      "Talk to Dr. And see what he says.",
      mergeChunkTexts("Talk to Dr.", "And see what he says.", hasOverlap = false),
    )
  }

  // ─── StreamRunner orchestration tests (hints, language carry-over, cancel, NPU fallback, unload, logs) ───

  private class FakeStreamLib(override val processor: String, val hasNpu: Boolean = true) : SpeechLib {
    val events = mutableListOf<String>()
    val seenHints = mutableListOf<String?>()
    val seenLangs = mutableListOf<String?>()
    var replies = ArrayDeque<ByteArray?>()
    var detectedLang: String? = "en"
    var encMs = 210.0
    var decMs = 640.0
    var npuFailsAtCall = -1
    private var npuCallCount = 0
    private var nextHandle = 0L
    private val npuHandles = mutableSetOf<Long>()

    override fun load(file: String, threads: Int): Long { events += "load $file"; return ++nextHandle }
    override fun loadNpu(file: String, threads: Int, encoderDir: String, libDir: String, cacheDir: String?): Long {
      if (!hasNpu) return 0L
      events += "loadNpu $file"
      return (++nextHandle).also { npuHandles += it }
    }
    override fun outOfMemory() = false
    override fun free(handle: Long) { events += "free $handle" }
    override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long): ByteArray? =
      transcribe(handle, pcm, count, hints, job, null)
    override fun transcribe(handle: Long, pcm: FloatArray, count: Int, hints: String?, job: Long, language: String?): ByteArray? {
      val onNpu = handle in npuHandles
      events += "${if (onNpu) "npu" else "plain"}:$handle"
      seenHints += hints
      seenLangs += language
      if (onNpu && ++npuCallCount == npuFailsAtCall) return null
      return if (replies.isEmpty()) "ok".toByteArray() else replies.removeFirst()
    }
    override fun abort(job: Long) { events += "abort $job" }
    override fun lastStatus() = "backend error"
    override fun lastDetectedLanguage() = detectedLang
    override fun lastEncMs() = encMs
    override fun lastDecMs() = decMs
  }

  private fun piece(i: Int, s0: Int, s1: Int, reason: CutReason = CutReason.PAUSE, ov: Boolean = false) =
    AudioPiece(i, s0 * RATE, s1 * RATE, FloatArray(RATE * 2), ov, reason)

  @Test fun whisperCarriesDetectedLanguageAndHintsAcrossPiecesAndLogsTimingsWithoutWords() {
    val gpu = FakeStreamLib("GPU")
    gpu.detectedLang = "es"
    gpu.replies.addLast("Abre AgentScreen.tsx.".toByteArray())
    gpu.replies.addLast("Y mueve el composer.".toByteArray())
    val logs = mutableListOf<String>()
    var clock = 1000L
    val session = Session({ listOf(gpu) }, { 4 }, { _ -> NpuFiles("/enc", "/lib") }) { logs += it }
    val runner = StreamRunner(session, ModelPin.whisperNpu, { File("whisper.gguf") }, "AgentScreen.tsx", job = 1, current = { 1 }, clockMs = { clock += 100; clock }, log = { logs += it })

    assertTrue(runner.processPiece(piece(0, 0, 14, CutReason.PAUSE)))
    val summary = runner.finish(piece(1, 14, 22, CutReason.STOP), 22_000L, "AgentScreen.tsx, Composer.tsx", { 420L }, 0L)!!

    assertEquals("Abre AgentScreen.tsx. Y mueve el composer.", summary.text)
    assertEquals(2, summary.pieces)
    assertFalse(summary.fellBack)
    // Piece 0 autodetected "es"; piece 1 carried "es"
    assertEquals(listOf(null, "es"), gpu.seenLangs)
    // Hints passed to every piece (fresh hints on stop piece)
    assertEquals(listOf("AgentScreen.tsx", "AgentScreen.tsx, Composer.tsx"), gpu.seenHints)
    // Logs contain per-piece & per-dictation timings and NEVER any spoken words
    assertTrue(logs.any { it.startsWith("piece: model=whisperNpu i=0 range=0.00..14.00s reason=pause enc_ms=210.0 dec_ms=640.0") && "lang=es" in it })
    assertTrue(logs.any { it.startsWith("dictation: model=whisperNpu path=stream audio=22.00s pieces=2 wait_after_stop_ms=420") })
    assertTrue(logs.none { "Abre" in it || "mueve" in it || "composer" in it })
  }

  @Test fun promptlessModelPassesNoHintsAndKeepsAutoLanguageWhenNoneReported() {
    val cpu = FakeStreamLib("CPU", hasNpu = false)
    cpu.detectedLang = null
    cpu.replies.addLast("Convert to GGUF.".toByteArray())
    cpu.replies.addLast("And quantize it.".toByteArray())
    val logs = mutableListOf<String>()
    val session = Session({ listOf(cpu) }, { 4 }) { logs += it }
    val cpuOnly = ModelPin("cpuOnly", gpu = false, prompt = false, strict = true, "cpu-only", 10L, "0".repeat(64), "https://huggingface.co/x")
    val runner = StreamRunner(session, cpuOnly, { File("cpu-only.gguf") }, "GGUF", job = 1, current = { 1 }, clockMs = { 100L }, log = { logs += it })

    assertTrue(runner.processPiece(piece(0, 0, 13, CutReason.PAUSE)))
    val summary = runner.finish(piece(1, 13, 20, CutReason.STOP), 20_000L, "GGUF", { 300L }, 0L)!!
    assertEquals("Convert to GGUF and quantize it.", summary.text)
    assertEquals(listOf<String?>(null, null), cpu.seenHints)
    assertEquals(listOf<String?>(null, null), cpu.seenLangs)
  }

  @Test fun cancelMidDictationDiscardsQueuedPiecesAndReturnsNull() {
    val gpu = FakeStreamLib("GPU")
    gpu.replies.addLast("First piece.".toByteArray())
    gpu.replies.addLast("Second piece.".toByteArray())
    var activeJob = 7L
    val session = Session({ listOf(gpu) }, { 4 }) {}
    val runner = StreamRunner(session, ModelPin.whisper, { File("w.gguf") }, null, job = 7L, current = { activeJob }, clockMs = { 0L }, log = {})

    assertTrue(runner.processPiece(piece(0, 0, 14)))
    activeJob = 0L // user tapped cancel!
    assertFalse(runner.processPiece(piece(1, 14, 28)))
    assertNull(runner.finish(piece(2, 28, 35, CutReason.STOP), 35_000L, null, { 0L }, 0L))
    // Only piece 0 ever reached transcribe; pieces 1 & 2 were skipped cleanly
    assertEquals(1, gpu.events.count { it.startsWith("plain:") })
  }

  @Test fun npuFailureOnPiece1FallsBackWithoutDuplicatingOrLosingPiece0AndNextDictationRetriesNpu() {
    val gpu = FakeStreamLib("GPU")
    gpu.npuFailsAtCall = 2 // piece 0 succeeds on NPU, piece 1 fails on NPU!
    gpu.replies.addLast("First sentence.".toByteArray())
    gpu.replies.addLast("Second sentence.".toByteArray())
    gpu.replies.addLast("Third sentence.".toByteArray())
    gpu.replies.addLast("Next dictation.".toByteArray())
    val session = Session({ listOf(gpu) }, { 4 }, { _ -> NpuFiles("/enc", "/lib") }) {}
    val file = { File("whisper.gguf") }
    val run1 = StreamRunner(session, ModelPin.whisperNpu, file, null, job = 1, current = { 1 }, clockMs = { 0L }, log = {})

    assertTrue(run1.processPiece(piece(0, 0, 14, CutReason.PAUSE)))
    assertTrue(run1.processPiece(piece(1, 14, 28, CutReason.PAUSE)))
    val s1 = run1.finish(piece(2, 28, 36, CutReason.STOP), 36_000L, null, { 200L }, 0L)!!

    assertEquals("First sentence. Second sentence. Third sentence.", s1.text)
    assertEquals(3, s1.pieces)
    assertTrue(s1.fellBack)
    // Piece 0 ran on NPU; piece 1 failed NPU -> fell back to plain; piece 2 stayed on plain without reloading NPU!
    assertEquals(listOf("loadNpu whisper.gguf", "npu:1", "npu:1", "free 1", "load whisper.gguf", "plain:2", "plain:2"), gpu.events)

    // Next dictation tries NPU again!
    val run2 = StreamRunner(session, ModelPin.whisperNpu, file, null, job = 2, current = { 2 }, clockMs = { 0L }, log = {})
    val s2 = run2.finish(piece(0, 0, 5, CutReason.STOP), 5_000L, null, { 100L }, 0L)!!
    assertEquals("Next dictation.", s2.text)
    assertFalse(s2.fellBack)
    assertEquals(listOf("free 2", "loadNpu whisper.gguf", "npu:3"), gpu.events.takeLast(3))
  }

  @Test fun modelDeletedMidRecordingFailsCleanlyWithNoModel() {
    val gpu = FakeStreamLib("GPU")
    var modelPresent = true
    val session = Session({ listOf(gpu) }, { 4 }) {}
    val runner = StreamRunner(session, ModelPin.whisper, { if (modelPresent) File("w.gguf") else null }, null, job = 1, current = { 1 }, clockMs = { 0L }, log = {})

    assertTrue(runner.processPiece(piece(0, 0, 14)))
    // Model unloaded & deleted mid-recording
    session.free()
    modelPresent = false
    assertFalse(runner.processPiece(piece(1, 14, 28)))
    val err = assertThrows(EngineError::class.java) {
      runner.finish(piece(2, 28, 34, CutReason.STOP), 34_000L, null, { 0L }, 0L)
    }
    assertEquals("noModel", err.code)
  }

  // ─── Whole recording at stop (splitOffline + transcribeBatch, path=stop) ───

  @Test fun offlineSplitKeepsShortAudioSingleAndCutsLongAudioAtPausesOr30sEdge() {
    // <= 30 s stays 1 exact unmodified piece
    val shortPcm = FloatArray(RATE * 25) { i -> (sin(2.0 * PI * 440.0 * i / RATE) * 0.1).toFloat() }
    val single = StreamChunker.splitOffline(shortPcm)
    assertEquals(1, single.size)
    assertEquals(CutReason.STOP, single[0].reason)
    assertFalse(single[0].hasOverlap)
    assertEquals(shortPcm.size, single[0].pcm.size)

    // 45 s with pauses at 14.0..14.6 s and 29.0..29.6 s cuts into 3 <= 30 s pieces
    val longPause = FloatArray(RATE * 45)
    for (i in 0 until RATE * 14) longPause[i] = (sin(2.0 * PI * 440.0 * i / RATE) * 0.12).toFloat()
    for (i in (RATE * 14 + RATE * 6 / 10) until RATE * 29) longPause[i] = (sin(2.0 * PI * 440.0 * i / RATE) * 0.12).toFloat()
    for (i in (RATE * 29 + RATE * 6 / 10) until RATE * 45) longPause[i] = (sin(2.0 * PI * 440.0 * i / RATE) * 0.12).toFloat()
    val pausePieces = StreamChunker.splitOffline(longPause)
    assertEquals(3, pausePieces.size)
    assertEquals(CutReason.PAUSE, pausePieces[0].reason)
    assertEquals(CutReason.PAUSE, pausePieces[1].reason)
    assertEquals(CutReason.STOP, pausePieces[2].reason)
    assertTrue(pausePieces.all { it.pcm.size <= RATE * 30 })

    // 40 s continuous speech with no pauses cuts at 30 s safety valve with 1 s overlap
    val cont = FloatArray(RATE * 40) { i -> (sin(2.0 * PI * 440.0 * i / RATE) * 0.12).toFloat() }
    val edgePieces = StreamChunker.splitOffline(cont)
    assertEquals(2, edgePieces.size)
    assertEquals(CutReason.EDGE, edgePieces[0].reason)
    assertFalse(edgePieces[0].hasOverlap)
    assertEquals(CutReason.STOP, edgePieces[1].reason)
    assertTrue(edgePieces[1].hasOverlap)
    assertEquals(edgePieces[0].endSample - RATE, edgePieces[1].startSample)
  }

  @Test fun streamingOffBatchCarriesLanguageMergesPausesLogsStopPathAndHandlesCancel() {
    val gpu = FakeStreamLib("GPU")
    gpu.detectedLang = "en"
    gpu.replies.addLast("Check systemctl status.".toByteArray())
    gpu.replies.addLast("For the GPU service.".toByteArray())
    val logs = mutableListOf<String>()
    val session = Session({ listOf(gpu) }, { 4 }) { logs += it }
    val runner = StreamRunner(session, ModelPin.whisper, { File("whisper.gguf") }, "systemctl", job = 1, current = { 1 }, clockMs = { 50L }, log = { logs += it }, pathLabel = "stop")

    val pieces = listOf(piece(0, 0, 14, CutReason.PAUSE), piece(1, 14, 34, CutReason.STOP))
    val summary = runner.transcribeBatch(pieces, 34_000L, "systemctl", { 1200L }, 0L)!!
    assertEquals("Check systemctl status for the GPU service.", summary.text)
    assertEquals(2, summary.pieces)
    assertEquals(listOf(null, "en"), gpu.seenLangs)
    assertEquals(listOf("systemctl", "systemctl"), gpu.seenHints)
    assertTrue(logs.any { it.startsWith("dictation: model=whisper path=stop audio=34.00s pieces=2 wait_after_stop_ms=1200") })

    // Cancel mid-batch stops before piece 1
    var activeJob = 2L
    val gpu2 = FakeStreamLib("GPU")
    gpu2.replies.addLast("First.".toByteArray())
    gpu2.replies.addLast("Second.".toByteArray())
    val session2 = Session({ listOf(gpu2) }, { 4 }) {}
    val runner2 = StreamRunner(session2, ModelPin.whisper, { File("whisper.gguf") }, null, job = 2L, current = {
      if (gpu2.events.count { it.startsWith("plain:") } >= 1) activeJob = 0L
      activeJob
    }, clockMs = { 0L }, log = {}, pathLabel = "stop")
    assertNull(runner2.transcribeBatch(pieces, 34_000L, null, { 0L }, 0L))
    assertEquals(1, gpu2.events.count { it.startsWith("plain:") })
  }

  // ─── Cohere 2B on NPU streaming tests ───

  @Test fun cohere2bNpuStreamsPiecesWithVocabHintsAutoLanguageAndThinkingPauseMerge() {
    val cpu = FakeStreamLib("CPU", hasNpu = true)
    cpu.detectedLang = null // cohere_v2 uses <|auto|> per piece
    cpu.encMs = 640.0
    cpu.decMs = 520.0
    cpu.replies.addLast("Convert the checkpoint to GGUF.".toByteArray())
    cpu.replies.addLast("And quantize it to Q8.".toByteArray())
    val logs = mutableListOf<String>()
    val session = Session(
      { listOf(cpu) },
      { 6 },
      { NpuFiles("/cohere-enc", "/lib", "/cohere-ctx") },
      { ModelPin.whisper to File("whisper.gguf") },
    ) { logs += it }
    val runner = StreamRunner(session, ModelPin.cohere2bNpu, { File("cohere2b.gguf") }, "GGUF, Q8", job = 1, current = { 1 }, clockMs = { 100L }, log = { logs += it })

    assertTrue(runner.processPiece(piece(0, 0, 14, CutReason.PAUSE)))
    val summary = runner.finish(piece(1, 14, 24, CutReason.STOP), 24_000L, "GGUF, Q8, ModelPin.kt", { 850L }, 0L)!!

    assertEquals("Convert the checkpoint to GGUF and quantize it to Q8.", summary.text)
    assertEquals(2, summary.pieces)
    assertFalse(summary.fellBack)
    assertNull(summary.fallbackModel)
    assertEquals(listOf("GGUF, Q8", "GGUF, Q8, ModelPin.kt"), cpu.seenHints)
    assertEquals(listOf<String?>(null, null), cpu.seenLangs)
    assertTrue(logs.any { it.startsWith("piece: model=cohere2bNpu i=0 range=0.00..14.00s reason=pause enc_ms=640.0 dec_ms=520.0") })
    assertTrue(logs.any { it.startsWith("dictation: model=cohere2bNpu path=stream audio=24.00s pieces=2 wait_after_stop_ms=850") })
    assertTrue(logs.none { "Convert" in it || "quantize" in it })
  }

  @Test fun cohere2bNpuFailureOnPiece1FallsBackToWhisperWithoutDuplicatingOrLosingPiece0AndRetriesNextTime() {
    val gpu = FakeStreamLib("GPU", hasNpu = false)
    gpu.detectedLang = "en"
    gpu.replies.addLast("Second piece on Whisper.".toByteArray())
    gpu.replies.addLast("Third piece on Whisper.".toByteArray())
    val cpu = FakeStreamLib("CPU", hasNpu = true)
    cpu.detectedLang = null
    cpu.npuFailsAtCall = 2 // piece 0 succeeds on Cohere NPU, piece 1 fails!
    cpu.replies.addLast("First piece on Cohere.".toByteArray())
    cpu.replies.addLast("Fresh dictation on Cohere.".toByteArray())

    val logs = mutableListOf<String>()
    val session = Session(
      { pin -> if (pin.gpu) listOf(gpu, cpu) else listOf(cpu) },
      { 6 },
      { NpuFiles("/cohere-enc", "/lib", "/cohere-ctx") },
      { ModelPin.whisper to File("whisper.gguf") },
    ) { logs += it }
    val cohereFile = { File("cohere2b.gguf") }

    val run1 = StreamRunner(session, ModelPin.cohere2bNpu, cohereFile, "harns", job = 1, current = { 1 }, clockMs = { 100L }, log = { logs += it })
    assertTrue(run1.processPiece(piece(0, 0, 14, CutReason.PAUSE)))
    assertTrue(run1.processPiece(piece(1, 14, 28, CutReason.PAUSE)))
    val s1 = run1.finish(piece(2, 28, 36, CutReason.STOP), 36_000L, "harns", { 400L }, 0L)!!

    assertEquals("First piece on Cohere. Second piece on Whisper. Third piece on Whisper.", s1.text)
    assertEquals(3, s1.pieces)
    assertTrue(s1.fellBack)
    assertEquals("whisper", s1.fallbackModel)
    // Whisper fallback detected "en" on piece 1 and carried it to piece 2!
    assertEquals(listOf(null, "en"), gpu.seenLangs)
    // Cohere NPU ran piece 0, failed piece 1, freed once; Whisper ran pieces 1 & 2 without retrying NPU mid-dictation
    assertEquals(listOf("loadNpu cohere2b.gguf", "npu:1", "npu:1", "free 1"), cpu.events)
    assertEquals(listOf("load whisper.gguf", "plain:1", "plain:1"), gpu.events)
    assertTrue(logs.any { "fallback_model=whisper" in it })

    // Next dictation retries Cohere 2B on the NPU again!
    val run2 = StreamRunner(session, ModelPin.cohere2bNpu, cohereFile, "harns", job = 2, current = { 2 }, clockMs = { 100L }, log = { logs += it })
    val s2 = run2.finish(piece(0, 0, 6, CutReason.STOP), 6_000L, "harns", { 200L }, 0L)!!
    assertEquals("Fresh dictation on Cohere.", s2.text)
    assertFalse(s2.fellBack)
    assertNull(s2.fallbackModel)
  }

  @Test fun cohere2bNpuFailureMidDictationWithNoFallbackThrowsNpuError() {
    val cpu = FakeStreamLib("CPU", hasNpu = true)
    cpu.npuFailsAtCall = 2
    cpu.replies.addLast("First piece.".toByteArray())
    val session = Session(
      { listOf(cpu) },
      { 6 },
      { NpuFiles("/cohere-enc", "/lib", "/cohere-ctx") },
      { null },
    ) {}
    val runner = StreamRunner(session, ModelPin.cohere2bNpu, { File("cohere2b.gguf") }, "harns", job = 1, current = { 1 }, clockMs = { 0L }, log = {})

    assertTrue(runner.processPiece(piece(0, 0, 14, CutReason.PAUSE)))
    assertFalse(runner.processPiece(piece(1, 14, 28, CutReason.PAUSE)))
    val err = assertThrows(EngineError::class.java) {
      runner.finish(piece(2, 28, 35, CutReason.STOP), 35_000L, "harns", { 0L }, 0L)
    }
    assertEquals("npu", err.code)
  }
}
