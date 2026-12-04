package dev.azaeldrm.harns.voice

import java.net.URL

/**
 * The one speech model harns downloads, pinned by exact revision, size and SHA-256, and the checks ModelStore makes on
 * it: pure functions, so they're unit-tested without a phone (src/test). Whisper large-v3-turbo (OpenAI, MIT) as
 * transcribe.cpp's authors converted it to GGUF, Q5_K_M.
 */
internal class ModelPin(val name: String, val size: Long, val sha256: String, val url: String) {
  /** The installed file's name, after its SHA-256, so a new pin never reads an old file. */
  val fileName get() = "$name-${sha256.take(16)}.gguf"
  val partName get() = "$name-${sha256.take(16)}.part"
  /** The download's size, said before it starts. */
  val megabytes get() = ((size + 500_000) / 1_000_000).toInt()

  /** Whether a finished file is this model: its exact size and SHA-256 (hex, any case). */
  fun matches(length: Long, digest: ByteArray) = length == size && hex(digest) == sha256.lowercase()

  /** A partial download's progress, kept under 100 until the file is checked and in place. */
  fun percent(done: Long) = (done.coerceIn(0, size) * 100 / size).toInt().coerceAtMost(99)

  /** Whether a 206 reply continues the partial file at [from] bytes, to the end of this file. */
  fun resumes(contentRange: String?, from: Long) = contentRange == "bytes $from-${size - 1}/$size"

  companion object {
    val turbo = ModelPin("whisper-large-v3-turbo-q5_k_m", 619_628_096L,
      "06fc9923c09fb3ae878ea12c34d1be3ed18fad039ab14b4b045c7b6c40af56b2",
      "https://huggingface.co/handy-computer/whisper-large-v3-turbo-gguf/resolve/18ada752005f5fddef499256f9a458d0b37a203a/whisper-large-v3-turbo-Q5_K_M.gguf")

    fun hex(digest: ByteArray) = digest.joinToString("") { "%02x".format(it) }

    /** Only Hugging Face and its CDNs, over HTTPS on the default port, with no credentials in the address: a redirect
     * anywhere else ends the download (as Hex's). */
    fun allowed(url: URL): Boolean {
      val host = url.host.lowercase()
      return url.protocol == "https" && url.userInfo == null && url.port in listOf(-1, 443) &&
        (host == "huggingface.co" || host.endsWith(".cdn.hf.co") || host == "cas-bridge.xethub.hf.co")
    }

    /** A Wi-Fi-first download waits on a network that charges for data, unless the person chose mobile data for it.
     * With no network at all it goes ahead and fails, saying there's no connection. */
    fun waitsForWifi(mobileDataChosen: Boolean, unmetered: Boolean?) = !mobileDataChosen && unmetered == false
  }
}
