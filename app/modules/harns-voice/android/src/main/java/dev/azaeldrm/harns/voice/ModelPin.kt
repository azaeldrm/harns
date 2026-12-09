package dev.azaeldrm.harns.voice

import java.net.URL

/**
 * A speech model harns can download, pinned by exact revision, size and SHA-256, and the checks ModelStore makes on it:
 * pure functions, so they're unit-tested without a phone (src/test). [id] is its name in the app (index.ts's ModelId),
 * [gpu] whether it runs on the GPU where there is one, [prompt] whether it takes hints,
 * [strict] whether a recording needs a stretch of speech to reach it (SpeechEdges.heard).
 */
internal class ModelPin(val id: String, val gpu: Boolean, val prompt: Boolean, val strict: Boolean, val name: String, val size: Long, val sha256: String, val url: String) {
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
    /** Whisper large-v3-turbo (OpenAI, MIT) as transcribe.cpp's authors converted it to GGUF. Q8_0: on the S24 Ultra's
     * CPU it transcribed an 11 s clip in 15.9 s against Q5_K_M's 24.7–58.9 s (ggml's Arm fast paths serve Q8_0, not
     * K-quants), word for word the same; there is no public Q4_0 of it. */
    val whisper = ModelPin("whisper", gpu = true, prompt = true, strict = false, "whisper-large-v3-turbo-q8_0", 886_381_728L,
      "257aa7ec9121c22c167d5e2c49e3e76b4ba0e6e27ebc13074eba0a80f8190220",
      "https://huggingface.co/handy-computer/whisper-large-v3-turbo-gguf/resolve/18ada752005f5fddef499256f9a458d0b37a203a/whisper-large-v3-turbo-Q8_0.gguf")

    /** Cohere Transcribe 2.0-nano (Cohere, Apache 2.0), converted by the same authors. On the S24 Ultra's CPU an 11 s clip
     * takes about 1 s; on its GPU (OpenCL) it writes only commas, so it stays on the CPU. It has no prompt: hints fix
     * spellings afterwards (the app's services/spelling.ts). */
    val nano = ModelPin("nano", gpu = false, prompt = false, strict = true, "cohere-transcribe-2.0-nano-q8_0", 527_797_280L,
      "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
      "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q8_0.gguf")

    val all = listOf(whisper, nano)
    fun named(id: String) = all.firstOrNull { it.id == id }

    /** Model files in the models folder that belong to none of [all] (an earlier pin's, or the voice benchmark's Q5_K_M,
     * which took 620 MB): deleted, so nothing is kept that dictation can't read. A model that isn't the chosen one stays. */
    fun leftovers(names: List<String>): List<String> {
      val ours = all.flatMap { listOf(it.fileName, it.partName) }
      return names.filter { n -> (n.startsWith("whisper-") || n.startsWith("cohere-")) && (n.endsWith(".gguf") || n.endsWith(".part")) && n !in ours }
    }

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
