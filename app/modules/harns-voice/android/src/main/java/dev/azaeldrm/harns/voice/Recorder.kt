package dev.azaeldrm.harns.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import kotlin.math.sqrt

/** What a recording gave: the samples to transcribe (speech and margins, at least 1.1 s), or why there are none. */
internal sealed interface Take {
  /** [ms]: how long the speech and its margins last, without the zeros after them. */
  class Speech(val pcm: FloatArray, val ms: Long) : Take
  data object Silent : Take
  data object Muted : Take
  data object Cancelled : Take
}

/**
 * One recording from the microphone for [pin]'s model: 16 kHz mono PCM, up to [CAP_SAMPLES], on its own thread from [start] until
 * [finish] or [cancel]. Tells [onLevel] the level and the time recorded about 20 times a second. No audio focus, no
 * playback, nothing written to storage: the samples live in memory until transcribed. Adapted from Hex's MicCapture
 * (github.com/anomalyco/hex, MIT).
 */
internal class Recorder(val pin: ModelPin, private val onLevel: (Float, Long) -> Unit) {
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
        edges.block(count, n, rms > .004)
        count += n
        onLevel(level(rms), count * 1000L / RATE)
      }
    } finally {
      try { if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop() } finally { record.release() }
    }
    if (cancelled) return Take.Cancelled
    val span = edges.heard(count, pin.strict) ?: return Take.Silent
    val kept = span.last + 1 - span.first
    // at least 1.1 s, zeros after the speech (Whisper wants a second or more)
    val out = FloatArray(maxOf(kept, RATE + RATE / 10))
    for (i in 0 until kept) out[i] = pcm[span.first + i] / 32768f
    return Take.Speech(out, kept * 1000L / RATE)
  }
}
