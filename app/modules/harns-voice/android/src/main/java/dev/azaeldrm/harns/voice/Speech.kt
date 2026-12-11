package dev.azaeldrm.harns.voice

import kotlin.math.log10
import kotlin.math.sqrt

const val RATE = 16_000
/** The longest recording: the box's timer stops at 1:00 (design deck, Voice in the box). */
const val CAP_SAMPLES = RATE * 60
/** Shortest buffer handed to transcribe.cpp: Whisper wants a second or more, padded with zeros after the speech. */
internal const val MIN_PAD_SAMPLES = RATE + RATE / 10
/** Sensitive voiced-block RMS threshold for leading/trailing speech detection (Hex's measured threshold on AudioSource.MIC).
 * Kept strictly separate from the adaptive pause-cut floor so soft word edges are never clipped. */
internal const val VOICE_RMS = 0.004

/** Audio the model hears before the first voiced block and after the last (Hex's measured margins: a word's soft edges
 * sit under the voiced test for a few hundred milliseconds). */
internal const val SPEECH_LEAD_MS = 300
internal const val SPEECH_TAIL_MS = 500
/** Voiced blocks less than SPEECH_GAP_MS apart form a stretch, which is speech once it holds SPEECH_MIN_MS of voice,
 * so a click or the tap on ✓ never stretches what the model hears. */
internal const val SPEECH_GAP_MS = 300
internal const val SPEECH_MIN_MS = 120
/** This long a run of exact zeros before any other sample means the phone muted the capture (Android's microphone
 * access switch): the recorder runs, but every buffer is silence. */
internal const val SILENCED_MS = 1000

/** The part of a recording the model transcribes: from [SPEECH_LEAD_MS] before the speech ([first], -1 for none: all of
 * it) to [SPEECH_TAIL_MS] after it ([last]), within the [count] samples recorded. Quiet around the speech only slows
 * it and invites stray words; pauses between words stay. (Hex's speechSpan.) */
internal fun speechSpan(first: Int, last: Int, count: Int, rate: Int = RATE): IntRange =
  if (first < 0) 0 until count
  else maxOf(0, first - rate * SPEECH_LEAD_MS / 1000) until minOf(count, last + rate * SPEECH_TAIL_MS / 1000)

/** Where speech starts ([first], -1 for none yet) and ends ([last]) in a recording, and how much of it was [voiced]
 * at all (samples), fed its blocks in order. (Hex's.) */
internal class SpeechEdges(private val rate: Int = RATE) {
  var first = -1
    private set
  var last = 0
    private set
  var voiced = 0
    private set
  private var start = -1
  private var end = 0
  private var voice = 0
  fun block(at: Int, n: Int, voiced: Boolean) {
    if (!voiced) return
    this.voiced += n
    if (start < 0 || at - end > rate * SPEECH_GAP_MS / 1000) { start = at; voice = 0 }
    voice += n; end = at + n
    if (voice >= rate * SPEECH_MIN_MS / 1000) { if (first < 0) first = start; last = end }
  }

  /** Whether [count] samples hold enough speech to transcribe: at least 0.1 s of voice over >= 0.25 s, and with
   * [strict], at least one contiguous [SPEECH_MIN_MS] stretch (clicks alone are rejected). */
  fun hasSpeech(count: Int, strict: Boolean): Boolean =
    !(voiced < rate / 10 || count < rate / 4 || strict && first < 0)

  /** What to transcribe of the [count] samples recorded, or null when nothing was said: under 0.1 s of voice, or, with
   * [strict], no stretch of speech (clicks alone). Models that can hallucinate on silence set [strict]. */
  fun heard(count: Int, strict: Boolean): IntRange? =
    if (!hasSpeech(count, strict)) null else speechSpan(first, last, count, rate)
}

/** A block's level for the waveform, 0..1: its RMS from -60 dBFS (0) to 0 dBFS (1). */
internal fun level(rms: Double) = if (rms <= 0) 0f else ((20 * log10(rms) + 60) / 60).coerceIn(0.0, 1.0).toFloat()

/** Why a streaming piece ended, for the harns-voice log. */
internal enum class CutReason(val label: String) {
  PAUSE("pause"),
  EDGE("edge"),
  STOP("stop"),
}

/** One piece cut from an ongoing recording (16 kHz mono float, padded to >= 1.1 s). [hasOverlap] is true when this
 * piece starts 1 s before the previous piece's end (only after a forced 30 s safety-valve edge cut). */
internal class AudioPiece(
  val index: Int,
  val startSample: Int,
  val endSample: Int,
  val pcm: FloatArray,
  val hasOverlap: Boolean,
  val reason: CutReason,
)

/**
 * Causal 50 ms-block chunker for silent background transcription while talking:
 *  - Below [minMs] (12 s), never cuts — short dictations go through the single-shot [SpeechEdges] path unchanged.
 *  - At >= [minMs], cuts cleanly at natural pauses (>= [pauseMs] of audio below the adaptive noise floor) with zero
 *    overlap.
 *  - If continuous speech reaches [maxMs] (30 s), searches the last [fallbackWindowMs] (5 s) for the lowest-energy
 *    100 ms split point and starts the next piece [fallbackOverlapMs] (1 s) earlier so word-level merge repairs any
 *    mid-word cut.
 *  - [SpeechEdges] always uses the fixed sensitive [voiceRms] (0.004) threshold, never the adaptive pause floor.
 */
internal class StreamChunker(
  private val rate: Int = RATE,
  private val minMs: Int = 12_000,
  private val maxMs: Int = 30_000,
  private val pauseMs: Int = 350,
  private val fallbackWindowMs: Int = 5_000,
  private val fallbackOverlapMs: Int = 1_000,
  private val voiceRms: Double = VOICE_RMS,
) {
  sealed interface FinishResult {
    data object Silent : FinishResult
    /** No background chunks were emitted (< 12 s or no pauses before stop): exact single-shot path. */
    class Single(val pcm: FloatArray, val audioMs: Long) : FinishResult
    /** One or more background pieces were already emitted; [tail] is null when the trailing audio is silent. */
    class Streamed(val tail: AudioPiece?, val audioMs: Long) : FinishResult
  }

  private val blockSamples = rate / 20 // 50 ms
  private val minSamples = (minMs.toLong() * rate / 1000L).toInt()
  private val maxSamples = (maxMs.toLong() * rate / 1000L).toInt()
  private val fbSamples = (fallbackWindowMs.toLong() * rate / 1000L).toInt()
  private val fbOverlapSamples = (fallbackOverlapMs.toLong() * rate / 1000L).toInt()
  private val needQuietBlocks = maxOf(1, pauseMs / 50)
  private val minPadSamples = rate + rate / 10

  private val allEdges = SpeechEdges(rate)
  private var chunkEdges = SpeechEdges(rate)
  private var totalSamples = 0
  private var chunkStart = 0
  private var lastCutEnd = 0
  private var nextHasOverlap = false
  private var emittedCount = 0
  private var quietRun = 0
  private var blockCount = 0
  private var noiseRms = 0.004
  private var speechRms = 0.05
  private var pauseCuts = 0
  private var edgeCuts = 0
  private var longestQuietBlocks = 0
  private var eligibleBlocks = 0

  /** Feeds one newly recorded block `pcm[offset until offset + n]` with precomputed RMS (0..1) and returns an
   * [AudioPiece] whenever a pause or window-edge cut fires, or null otherwise. */
  fun feed(pcm: ShortArray, offset: Int, n: Int, rms: Double): AudioPiece? {
    if (n <= 0) return null
    if (blockCount == 0) {
      noiseRms = minOf(rms, 0.03)
      speechRms = maxOf(rms, 0.03)
    } else {
      if (rms < noiseRms) {
        noiseRms = 0.7 * noiseRms + 0.3 * rms
      } else if (rms < noiseRms * 1.8 + 0.005) {
        noiseRms = 0.96 * noiseRms + 0.04 * rms
      }
      if (rms > speechRms) {
        speechRms = 0.8 * speechRms + 0.2 * rms
      } else if (rms > noiseRms * 2.5) {
        speechRms = 0.985 * speechRms + 0.015 * rms
      }
    }
    blockCount++

    val voiced = rms > voiceRms
    allEdges.block(offset, n, voiced)
    chunkEdges.block(offset - chunkStart, n, voiced)
    totalSamples = offset + n

    val curLen = totalSamples - chunkStart
    val quietThresh = quietThreshold()

    val hasRealSpeech = chunkEdges.hasSpeech(curLen, strict = true)
    if (curLen >= minSamples && hasRealSpeech) {
      eligibleBlocks++
      if (rms < quietThresh) {
        quietRun++
        longestQuietBlocks = maxOf(longestQuietBlocks, quietRun)
        if (quietRun >= needQuietBlocks) {
          val pauseSamples = needQuietBlocks * blockSamples
          val cut = totalSamples - pauseSamples / 2
          pauseCuts++
          return emit(pcm, cut, overlapSamples = 0, reason = CutReason.PAUSE)
        }
      } else {
        quietRun = 0
      }
    } else {
      quietRun = 0
    }

    if (totalSamples - chunkStart >= maxSamples) {
      if (!hasRealSpeech) {
        // Long silence before speech: slide chunkStart forward so speech starting after 30 s never emits a silent chunk.
        chunkStart = maxOf(chunkStart, totalSamples - rate * SPEECH_LEAD_MS / 1000)
        chunkEdges = SpeechEdges(rate)
        quietRun = 0
        return null
      }
      val limit = chunkStart + maxSamples
      val cut = if (fbSamples > 0) {
        val s0 = if (limit > chunkStart + fbSamples) limit - fbSamples else chunkStart
        findSplitEnergy(pcm, s0, limit, window = rate / 10)
      } else {
        limit
      }
      edgeCuts++
      return emit(pcm, cut, overlapSamples = fbOverlapSamples, reason = CutReason.EDGE)
    }
    return null
  }

  /** Ends the recording and returns either [FinishResult.Single] (exact short-clip path), [FinishResult.Streamed]
   * (with an optional non-silent tail), or [FinishResult.Silent]. */
  fun finish(pcm: ShortArray, strict: Boolean): FinishResult {
    if (emittedCount == 0) {
      val span = allEdges.heard(totalSamples, strict) ?: return FinishResult.Silent
      val kept = span.last + 1 - span.first
      return FinishResult.Single(sliceFloat(pcm, span.first, span.last + 1), kept * 1000L / rate)
    }
    val allSpan = allEdges.heard(totalSamples, strict)
    val audioMs = if (allSpan != null) (allSpan.last + 1 - allSpan.first) * 1000L / rate else totalSamples * 1000L / rate
    val rem = totalSamples - chunkStart
    val newAfterCut = totalSamples - lastCutEnd
    // Skip silent tails (e.g. user paused >= 350 ms right before tapping ✓) or empty slivers right after an edge cut.
    if (rem <= 0 || newAfterCut < rate / 10 || !chunkEdges.hasSpeech(rem, strict = true)) {
      return FinishResult.Streamed(null, audioMs)
    }
    var s0 = chunkStart
    var s1 = totalSamples
    if (chunkEdges.first >= 0) {
      val tailEnd = minOf(totalSamples, chunkStart + chunkEdges.last + rate * SPEECH_TAIL_MS / 1000)
      s1 = maxOf(s0 + minOf(rem, rate / 4), tailEnd)
    }
    val tail = AudioPiece(emittedCount++, s0, s1, sliceFloat(pcm, s0, s1), nextHasOverlap, CutReason.STOP)
    return FinishResult.Streamed(tail, audioMs)
  }

  /** Full trimmed recording as 16 kHz float PCM (for saving last-failed-recording.wav if an NPU failure has no fallback). */
  fun fullSpeechPcm(pcm: ShortArray, strict: Boolean): FloatArray? {
    val span = allEdges.heard(totalSamples, strict) ?: return if (totalSamples > 0) sliceFloat(pcm, 0, totalSamples) else null
    return sliceFloat(pcm, span.first, span.last + 1)
  }

  /** One line for the harns-voice log: how many background pieces were cut and, when none, why the whole recording is
   * transcribed at stop instead (shorter than 12 s, or no pause of [pauseMs] once 12 s of speech had been heard). */
  fun describe(): String {
    val recS = String.format(java.util.Locale.US, "%.1f", totalSamples.toDouble() / rate)
    val stats = "recorded=${recS}s cuts=${pauseCuts + edgeCuts} (pause=$pauseCuts edge=$edgeCuts) " +
      "longest_quiet_after_12s_ms=${longestQuietBlocks * 50} need_ms=$pauseMs " +
      String.format(java.util.Locale.US, "quiet_thresh=%.4f noise_rms=%.4f speech_rms=%.4f", quietThreshold(), noiseRms, speechRms)
    if (emittedCount > 0) return "background pieces: $stats"
    val why = when {
      totalSamples < minSamples -> "shorter than ${minMs / 1000} s"
      eligibleBlocks == 0 -> "no speech heard after ${minMs / 1000} s"
      else -> "no pause of $pauseMs ms after ${minMs / 1000} s"
    }
    return "no background piece ($why), whole recording at stop: $stats"
  }

  internal fun quietThreshold(): Double {
    val dyn = noiseRms + 0.18 * maxOf(0.0, speechRms - noiseRms)
    val byFloor = noiseRms * 2.2 + 0.004
    return minOf(dyn, byFloor).coerceIn(0.010, 0.060)
  }

  private fun emit(pcm: ShortArray, rawCut: Int, overlapSamples: Int, reason: CutReason): AudioPiece {
    val cut = rawCut.coerceIn(chunkStart + 1, totalSamples)
    val piece = AudioPiece(emittedCount++, chunkStart, cut, sliceFloat(pcm, chunkStart, cut), nextHasOverlap, reason)
    val nextStart = if (overlapSamples > 0 && cut > chunkStart + overlapSamples) cut - overlapSamples else cut
    chunkStart = nextStart
    lastCutEnd = cut
    nextHasOverlap = nextStart < cut
    quietRun = 0
    // Recompute SpeechEdges over already-buffered samples in [chunkStart, totalSamples) using fixed voiceRms.
    chunkEdges = SpeechEdges(rate)
    var pos = chunkStart
    while (pos < totalSamples) {
      val bn = minOf(blockSamples, totalSamples - pos)
      chunkEdges.block(pos - chunkStart, bn, blockRmsShort(pcm, pos, bn) > voiceRms)
      pos += bn
    }
    return piece
  }

  private fun sliceFloat(pcm: ShortArray, start: Int, end: Int): FloatArray {
    val kept = maxOf(0, end - start)
    val out = FloatArray(maxOf(kept, minPadSamples))
    for (i in 0 until kept) out[i] = pcm[start + i] / 32768f
    return out
  }

  companion object {
    /** Maximum single-piece duration (30 s): above this, a whole recording transcribed at stop splits at pauses so Whisper
     * never hits multi-window TRANSCRIBE_TIMESTAMPS_NONE sentence drops. */
    const val OFFLINE_SPLIT_THRESHOLD_SAMPLES = RATE * 30

    /** Splits a finished recording ([pcm], 16 kHz mono float) when it gave no background piece: <= 30 s stays one exact
     * piece, > 30 s is fed through the same adaptive pause/edge chunker so every piece is <= 30 s. */
    fun splitOffline(pcm: FloatArray, strict: Boolean = false): List<AudioPiece> {
      if (pcm.size <= OFFLINE_SPLIT_THRESHOLD_SAMPLES) {
        return listOf(AudioPiece(0, 0, pcm.size, pcm, hasOverlap = false, reason = CutReason.STOP))
      }
      val shorts = ShortArray(pcm.size) { i -> (pcm[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort() }
      val chunker = StreamChunker()
      val pieces = mutableListOf<AudioPiece>()
      val block = RATE / 20
      var pos = 0
      while (pos < pcm.size) {
        val n = minOf(block, pcm.size - pos)
        var energy = 0.0
        for (i in pos until pos + n) {
          val v = pcm[i].toDouble()
          energy += v * v
        }
        val rms = sqrt(energy / n)
        chunker.feed(shorts, pos, n, rms)?.let { p ->
          pieces += AudioPiece(p.index, p.startSample, p.endSample, copyFloatPadded(pcm, p.startSample, p.endSample), p.hasOverlap, p.reason)
        }
        pos += n
      }
      when (val done = chunker.finish(shorts, strict)) {
        is FinishResult.Streamed -> done.tail?.let { t ->
          pieces += AudioPiece(t.index, t.startSample, t.endSample, copyFloatPadded(pcm, t.startSample, t.endSample), t.hasOverlap, t.reason)
        }
        is FinishResult.Single -> pieces += AudioPiece(0, 0, pcm.size, pcm, hasOverlap = false, reason = CutReason.STOP)
        FinishResult.Silent -> if (pieces.isEmpty()) pieces += AudioPiece(0, 0, pcm.size, pcm, hasOverlap = false, reason = CutReason.STOP)
      }
      return pieces
    }

    private fun copyFloatPadded(src: FloatArray, start: Int, end: Int): FloatArray {
      val s0 = start.coerceIn(0, src.size)
      val s1 = end.coerceIn(s0, src.size)
      val kept = s1 - s0
      val out = FloatArray(maxOf(kept, MIN_PAD_SAMPLES))
      src.copyInto(out, 0, s0, s1)
      return out
    }
  }
}

private fun blockRmsShort(pcm: ShortArray, start: Int, count: Int): Double {
  if (count <= 0) return 0.0
  var energy = 0.0
  for (i in start until start + count) {
    val s = pcm[i].toDouble()
    energy += s * s
  }
  return sqrt(energy / count) / 32768.0
}

/** Lowest-energy [window]-sample boundary in `pcm[start until end]` (port of Cohere longform find_split_point_energy). */
internal fun findSplitEnergy(pcm: ShortArray, start: Int, end: Int, window: Int = 1600): Int {
  if (end <= start) return start
  val segLen = end - start
  if (segLen <= window) return (start + end) / 2
  var minE = Double.POSITIVE_INFINITY
  var best = start
  val upper = segLen - window
  var i = 0
  while (i < upper) {
    val e = blockRmsShort(pcm, start + i, window)
    if (e < minE) {
      minE = e
      best = start + i
    }
    i += window
  }
  return best
}

// ─── Piece text merging (overlap alignment + mid-sentence thinking-pause join) ───

private val WHITESPACE = Regex("\\s+")
private val EDGE_PUNCT = setOf('.', ',', ';', ':', '!', '?', '"', '\'', '(', ')', '[', ']', '{', '}')
private val ABBREVS = setOf("mr", "mrs", "ms", "dr", "st", "vs", "etc", "jr", "sr", "prof")
private val PROTECTED_FIRST = setOf("i", "i'm", "i'll", "i've", "i'd")

/** Words that cannot grammatically end a standalone English sentence (a trailing '.' is a stray pause period). */
private val DANGLING_END_WORDS = setOf(
  "a", "an", "the", "my", "your", "our", "their", "its", "his", "every",
  "and", "or", "nor", "but", "yet", "if", "unless", "until", "while",
  "whereas", "although", "though", "because", "since",
  "of", "into", "onto", "from", "without", "between", "among", "during",
  "despite", "toward", "towards", "against", "per", "via",
  "which", "whom", "whose",
)

/** Clause-continuation words that indicate a mid-sentence pause rather than a new sentence (when the next clause is not a question). */
private val CONTINUATION_STARTERS = setOf(
  "and", "or", "nor", "so", "yet",
  "which", "whom", "whose", "than",
  "until", "unless", "whereas",
  "of", "into", "onto", "from", "without", "between", "through", "against", "toward", "towards", "about", "with",
  "for", "to",
  "is", "are", "was", "were", "has", "have", "had", "does", "did",
  "will", "would", "could", "should", "can", "may", "might", "must",
)

private fun normWord(word: String): String = buildString(word.length) {
  for (c in word) if (c.isLetterOrDigit()) append(c.lowercaseChar())
}

private fun stripEdgePunct(word: String): String {
  var s = 0
  var e = word.length
  while (s < e && word[s] in EDGE_PUNCT) s++
  while (e > s && word[e - 1] in EDGE_PUNCT) e--
  return word.substring(s, e)
}

private fun hintCapitals(hints: String?): Set<String> {
  if (hints.isNullOrBlank()) return emptySet()
  val out = HashSet<String>()
  for (raw in hints.split(",")) {
    val term = raw.trim()
    if (term.isEmpty()) continue
    for (part in term.split(WHITESPACE)) {
      val core = stripEdgePunct(part)
      if (core.isNotEmpty() && core[0].isUpperCase()) out += core.lowercase()
    }
  }
  return out
}

private fun shouldKeepCase(word: String, hintCaps: Set<String>): Boolean {
  val core = stripEdgePunct(word)
  if (core.isEmpty()) return true
  val low = core.lowercase()
  if (low in PROTECTED_FIRST) return true
  for (c in core) {
    if (c in "./_-:@" || c.isDigit()) return true
  }
  for (i in 1 until core.length) {
    if (core[i].isUpperCase()) return true
  }
  if (core.length == 1 && low != "a") return true
  return low in hintCaps
}

private fun lowercaseFirst(text: String, hintCaps: Set<String>): String {
  val sp = text.indexOf(' ')
  val first = if (sp < 0) text else text.substring(0, sp)
  if (shouldKeepCase(first, hintCaps)) return text
  val chars = first.toCharArray()
  for (i in chars.indices) {
    if (chars[i].isLetter()) {
      if (chars[i].isUpperCase()) chars[i] = chars[i].lowercaseChar()
      break
    }
  }
  val fixedFirst = String(chars)
  return if (sp < 0) fixedFirst else fixedFirst + text.substring(sp)
}

/**
 * Joins [prev] and [next] from consecutive streaming pieces:
 *  - When [hasOverlap] is true (after a 30 s safety-valve edge cut), aligns matching normalized words across the 1 s
 *    overlap window and drops duplicate/clipped edge words.
 *  - On pause cuts (or when overlap alignment finds no match), avoids forcing fake sentence breaks across mid-sentence
 *    thinking pauses: deduplicates an accidental repeated boundary word, lowercases a non-proper continuation word when
 *    [prev] didn't end a sentence, and drops a stray trailing period on [prev] when [prev] ended on a dangling function
 *    word or [next] begins a continuation clause (not a question).
 */
internal fun mergeChunkTexts(prev: String, next: String, hasOverlap: Boolean, hints: String? = null): String {
  val a = prev.trim()
  val b = next.trim()
  if (a.isEmpty()) return b
  if (b.isEmpty()) return a

  val wa = a.split(WHITESPACE)
  val wb = b.split(WHITESPACE)

  if (hasOverlap) {
    val na = wa.map(::normWord)
    val nb = wb.map(::normWord)
    val maxWin = 14
    val aStart = maxOf(0, wa.size - maxWin)
    val bLim = minOf(wb.size, maxWin)
    var bestScore = 0
    var bestIa = wa.size
    var bestIb = 0
    var bestLen = 0
    for (ia in aStart until wa.size) {
      for (ib in 0 until bLim) {
        var len = 0
        while (ia + len < wa.size && ib + len < bLim && na[ia + len].isNotEmpty() && na[ia + len] == nb[ib + len]) {
          len++
        }
        if (len == 0) continue
        val skipA = wa.size - (ia + len)
        val skipB = ib
        if (skipA > 2 || skipB > 2) continue
        if (len == 1 && (skipA != 0 || skipB != 0 || na[ia].length < 4)) continue
        val score = len * 10 - (skipA + skipB) * 3
        if (score > bestScore) {
          bestScore = score
          bestIa = ia
          bestIb = ib
          bestLen = len
        }
      }
    }
    if (bestLen > 0) {
      val merged = ArrayList<String>(bestIa + wb.size - bestIb)
      for (i in 0 until bestIa + bestLen) merged.add(wa[i])
      for (i in bestIb + bestLen until wb.size) merged.add(wb[i])
      return merged.joinToString(" ")
    }
  }

  val hintCaps = hintCapitals(hints)
  val lastChar = a.last()

  // Case 1: prev did not end with sentence-ending punctuation (mid-sentence pause).
  if (lastChar !in ".?!") {
    val lastNorm = normWord(wa.last())
    if (lastNorm.isNotEmpty() && lastNorm == normWord(wb.first())) {
      val rest = wb.drop(1).joinToString(" ")
      return if (rest.isEmpty()) a else "$a $rest"
    }
    return "$a ${lowercaseFirst(b, hintCaps)}"
  }

  // Case 2: prev ends with a single '.' (not '..'/'...') -> strip stray pause period when clearly mid-sentence.
  if (lastChar == '.' && !a.endsWith("..")) {
    val stem = wa.last().dropLast(1)
    val stemLow = stem.lowercase()
    if (stemLow !in ABBREVS) {
      val firstCore = stripEdgePunct(wb.first())
      val firstLow = firstCore.lowercase()
      var clauseEnd = b.length
      for (i in b.indices) {
        if (b[i] in ".?!") { clauseEnd = i; break }
      }
      val nextIsQuestion = clauseEnd < b.length && b[clauseEnd] == '?'
      val startsLower = firstCore.isNotEmpty() && firstCore[0].isLowerCase()
      val danglingPrev = stemLow in DANGLING_END_WORDS
      val contNext = firstLow in CONTINUATION_STARTERS && !nextIsQuestion
      if (startsLower || danglingPrev || contNext) {
        val stripped = a.dropLast(1)
        val stemNorm = normWord(stem)
        if (stemNorm.isNotEmpty() && stemNorm == normWord(wb.first())) {
          val rest = wb.drop(1).joinToString(" ")
          return if (rest.isEmpty()) stripped else "$stripped $rest"
        }
        return "$stripped ${lowercaseFirst(b, hintCaps)}"
      }
    }
  }

  return "$a $b"
}
