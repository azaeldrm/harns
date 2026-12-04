package dev.azaeldrm.harns.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import kotlin.math.log10
import kotlin.math.sqrt

const val RATE = 16_000
/** The longest recording: the box's timer stops at 1:00 (design deck, Voice in the box). */
const val CAP_SAMPLES = RATE * 60

/** Audio Whisper hears before the first voiced block and after the last (Hex's measured margins: a word's soft edges
 * sit under the voiced test for a few hundred milliseconds). */
internal const val SPEECH_LEAD_MS = 300
internal const val SPEECH_TAIL_MS = 500
/** Voiced blocks less than SPEECH_GAP_MS apart form a stretch, which is speech once it holds SPEECH_MIN_MS of voice,
 * so a click or the tap on ✓ never stretches what Whisper hears. */
internal const val SPEECH_GAP_MS = 300
internal const val SPEECH_MIN_MS = 120
/** This long a run of exact zeros before any other sample means the phone muted the capture (Android's microphone
 * access switch): the recorder runs, but every buffer is silence. */
internal const val SILENCED_MS = 1000

/** The part of a recording Whisper transcribes: from [SPEECH_LEAD_MS] before the speech ([first], -1 for none: all of
 * it) to [SPEECH_TAIL_MS] after it ([last]), within the [count] samples recorded. Quiet around the speech only slows
 * Whisper and invites stray words; pauses between words stay. (Hex's speechSpan.) */
internal fun speechSpan(first: Int, last: Int, count: Int, rate: Int = RATE): IntRange =
  if (first < 0) 0 until count
  else maxOf(0, first - rate * SPEECH_LEAD_MS / 1000) until minOf(count, last + rate * SPEECH_TAIL_MS / 1000)

/** Where speech starts ([first], -1 for none yet) and ends ([last]) in a recording, fed its blocks in order. (Hex's.) */
internal class SpeechEdges(private val rate: Int = RATE) {
  var first = -1
    private set
  var last = 0
    private set
  private var start = -1
  private var end = 0
  private var voice = 0
  fun block(at: Int, n: Int, voiced: Boolean) {
    if (!voiced) return
    if (start < 0 || at - end > rate * SPEECH_GAP_MS / 1000) { start = at; voice = 0 }
    voice += n; end = at + n
    if (voice >= rate * SPEECH_MIN_MS / 1000) { if (first < 0) first = start; last = end }
  }
}

/** A block's level for the waveform, 0..1: its RMS from -60 dBFS (0) to 0 dBFS (1). */
internal fun level(rms: Double) = if (rms <= 0) 0f else ((20 * log10(rms) + 60) / 60).coerceIn(0.0, 1.0).toFloat()

/** What a recording gave: the samples to transcribe (speech and margins, at least 1.1 s), or why there are none. */
internal sealed interface Take {
  class Speech(val pcm: FloatArray, val recordedMs: Long) : Take
  data object Silent : Take
  data object Muted : Take
  data object Cancelled : Take
}

/**
 * One recording from the microphone: 16 kHz mono PCM, up to [CAP_SAMPLES], on its own thread from [start] until
 * [finish] or [cancel]. Tells [onLevel] the level and the time recorded about 20 times a second. No audio focus, no
 * playback, nothing written to storage: the samples live in memory until transcribed. Adapted from Hex's MicCapture
 * (github.com/anomalyco/hex, MIT).
 */
internal class Recorder(private val onLevel: (Float, Long) -> Unit) {
  @Volatile private var finishing = false
  @Volatile private var cancelled = false
  private var thread: Thread? = null
  private var take: Take? = null
  private var failure: Throwable? = null
  private val lock = Object()

  /** Opens the microphone; throws (SecurityException without the permission) when it can't. */
  @SuppressLint("MissingPermission")
  fun start() {
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    check(min > 0) { "No microphone" }
    val record = AudioRecord.Builder()
      // MIC, as Hex: its voiced test (RMS above 0.004) was measured on this source
      .setAudioSource(MediaRecorder.AudioSource.MIC)
      .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO)
        .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
      .setBufferSizeInBytes(maxOf(min, RATE * 2)).build()
    if (record.state != AudioRecord.STATE_INITIALIZED) { record.release(); error("Microphone unavailable") }
    record.startRecording()
    if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) { record.release(); error("Microphone unavailable") }
    thread = Thread({
      val result = try { record(record) } catch (e: Throwable) { failure = e; null }
      synchronized(lock) { take = result ?: Take.Cancelled; lock.notifyAll() }
    }, "harns recording").also { it.start() }
  }

  /** ✓ (or the 1-minute cap): stops recording and gives what was heard; blocks until the recorder has stopped. */
  fun finish(): Take {
    finishing = true
    synchronized(lock) { while (take == null) lock.wait() }
    failure?.let { throw it }
    return take!!
  }

  /** ✕: stops recording and keeps nothing. */
  fun cancel() { cancelled = true }

  /** Whether ✕ came, even after the recording had already stopped. */
  val wasCancelled get() = cancelled

  private fun record(record: AudioRecord): Take {
    val pcm = ShortArray(CAP_SAMPLES)
    val block = RATE / 20 // 50 ms: the level ~20 times a second
    var count = 0
    var voiced = 0
    var zeros = 0
    var live = false
    val edges = SpeechEdges()
    try {
      while (!finishing && !cancelled && count < pcm.size) {
        val n = record.read(pcm, count, minOf(block, pcm.size - count), AudioRecord.READ_BLOCKING)
        check(n > 0) { "Microphone read failed" }
        var energy = 0.0
        for (i in count until count + n) {
          val s = pcm[i].toInt()
          if (s != 0) live = true
          energy += s.toDouble() * s
        }
        if (!live) { zeros += n; if (zeros >= RATE * SILENCED_MS / 1000) return Take.Muted }
        val rms = sqrt(energy / n) / 32768.0
        if (rms > .004) voiced += n
        edges.block(count, n, rms > .004)
        count += n
        onLevel(level(rms), count * 1000L / RATE)
      }
    } finally {
      try { if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop() } finally { record.release() }
    }
    if (cancelled) return Take.Cancelled
    if (voiced < RATE / 10 || count < RATE / 4) return Take.Silent
    val span = speechSpan(edges.first, edges.last, count)
    val kept = span.last + 1 - span.first
    // at least 1.1 s, zeros after the speech (Whisper wants a second or more)
    val out = FloatArray(maxOf(kept, RATE + RATE / 10))
    for (i in 0 until kept) out[i] = pcm[span.first + i] / 32768f
    return Take.Speech(out, count * 1000L / RATE)
  }
}
