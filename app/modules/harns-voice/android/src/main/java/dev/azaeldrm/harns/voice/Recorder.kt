package dev.azaeldrm.harns.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import kotlin.math.sqrt

/** What a recording gave: single-shot samples (< 12 s or no pauses), streamed pieces with an optional tail, or why
 * there are none. */
internal sealed interface Take {
  /** Single-shot recording (< 12 s or no background cuts): exact existing path. [ms]: speech and margins without trailing zeros. */
  class Speech(val pcm: FloatArray, val ms: Long) : Take
  /** Long recording with >= 1 piece already sent to [Recorder]'s `onPiece` callback. [tail] is null when the trailing
   * audio after the last cut held no speech. [fullPcm] extracts the complete trimmed recording if a fallback needs it. */
  class Streamed(val tail: AudioPiece?, val ms: Long, val fullPcm: () -> FloatArray?) : Take
  data object Silent : Take
  data object Muted : Take
  data object Cancelled : Take
}

/**
 * One recording from the microphone for [pin]'s model: 16 kHz mono PCM, up to [CAP_SAMPLES], on its own thread from [start] until
 * [finish] or [cancel]. Tells [onLevel] the level and the time recorded about 20 times a second, and hands finished
 * stretches (>= 12 s at natural pauses or 30 s safety-valve cuts) to [onPiece] so the model transcribes while the
 * person keeps speaking. On a CPU-only phone [cpuOnly] waits until 30 s: each background piece costs a full 30 s encode
 * there, so pieces would make a long dictation about twice as slow. No audio focus, no playback, nothing written to
 * storage: the samples live in memory until transcribed. Adapted from Hex's MicCapture (github.com/anomalyco/hex, MIT).
 */
internal class Recorder(
  val pin: ModelPin,
  private val onLevel: (Float, Long) -> Unit,
  private val onPiece: (AudioPiece) -> Unit,
  private val cpuOnly: Boolean = false,
) {
  @Volatile private var finishing = false
  @Volatile private var cancelled = false
  /** After [finish]: the chunker's one-line account of its cuts (or why there were none). */
  @Volatile var streamNote: String? = null
    private set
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
    runCatching { Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO) }
    val pcm = ShortArray(CAP_SAMPLES)
    val block = RATE / 20 // 50 ms: the level ~20 times a second
    var count = 0
    var zeros = 0
    var live = false
    val chunker = StreamChunker(minMs = if (cpuOnly) 30_000 else 12_000)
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
        val piece = chunker.feed(pcm, count, n, rms)
        if (piece != null && !cancelled) onPiece(piece)
        count += n
        onLevel(level(rms), count * 1000L / RATE)
      }
    } finally {
      try { if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop() } finally { record.release() }
    }
    if (cancelled) return Take.Cancelled
    val done = chunker.finish(pcm, pin.strict)
    streamNote = chunker.describe()
    return when (done) {
      StreamChunker.FinishResult.Silent -> Take.Silent
      is StreamChunker.FinishResult.Single -> Take.Speech(done.pcm, done.audioMs)
      is StreamChunker.FinishResult.Streamed -> Take.Streamed(done.tail, done.audioMs) { chunker.fullSpeechPcm(pcm, pin.strict) }
    }
  }
}
