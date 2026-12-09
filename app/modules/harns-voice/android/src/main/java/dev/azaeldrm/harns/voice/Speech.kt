package dev.azaeldrm.harns.voice

import kotlin.math.log10

const val RATE = 16_000
/** The longest recording: the box's timer stops at 1:00 (design deck, Voice in the box). */
const val CAP_SAMPLES = RATE * 60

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

  /** What to transcribe of the [count] samples recorded, or null when nothing was said: under 0.1 s of voice, or, with
   * [strict], no stretch of speech (clicks alone). Cohere nano is strict: it can write words for silence. */
  fun heard(count: Int, strict: Boolean): IntRange? =
    if (voiced < rate / 10 || count < rate / 4 || strict && first < 0) null else speechSpan(first, last, count, rate)
}

/** A block's level for the waveform, 0..1: its RMS from -60 dBFS (0) to 0 dBFS (1). */
internal fun level(rms: Double) = if (rms <= 0) 0f else ((20 * log10(rms) + 60) / 60).coerceIn(0.0, 1.0).toFloat()
