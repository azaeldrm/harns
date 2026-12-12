package dev.azaeldrm.harns.voice

import java.net.URL

/**
 * A speech model harns can download, pinned by exact revision, size and SHA-256, and the checks ModelStore makes on it:
 * pure functions, so they're unit-tested without a phone (src/test). [id] is its name in the app (index.ts's ModelId),
 * [gpu] whether it runs on the GPU where there is one, [prompt] whether it takes hints,
 * [strict] whether a recording needs a stretch of speech to reach it (SpeechEdges.heard). [encoder] is set for Whisper on
 * the NPU, whose own download is that encoder (EncoderStore) and whose decoder is Whisper's file: its [size] is the
 * encoder's, unpacked.
 */
internal class ModelPin(val id: String, val gpu: Boolean, val prompt: Boolean, val strict: Boolean, val name: String, val size: Long, val sha256: String, val url: String, val encoder: EncoderPin? = null) {
  /** The installed file's name (the encoder's folder's), after its SHA-256, so a new pin never reads an old file. */
  val fileName get() = encoder?.folderName ?: "$name-${sha256.take(16)}.gguf"
  val partName get() = encoder?.partName ?: "$name-${sha256.take(16)}.part"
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

    /** Whisper small (OpenAI, MIT) as transcribe.cpp's authors converted it to GGUF. The CPU choice: about a seventh
     * of turbo's encoder work (270 MB against 886 MB), so it keeps up on phones whose GPU can't run Whisper. Published
     * LibriSpeech test-clean word error rate 3.33% against turbo's 2.01%; how it hears a person's own technical words is
     * untested. harns offers it, never switches to it by itself. */
    val whisperSmall = ModelPin("whisperSmall", gpu = false, prompt = true, strict = false, "whisper-small-q8_0", 269_751_136L,
      "9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860",
      "https://huggingface.co/handy-computer/whisper-small-gguf/resolve/4afdc7942ecf1997f359deae48a63506b062eac4/whisper-small-Q8_0.gguf")

    /** Cohere Transcribe 2.0-nano (Cohere, Apache 2.0), converted by the same authors. On the S24 Ultra's CPU an 11 s clip
     * takes about 1 s; on its GPU (OpenCL) it writes only commas, so it stays on the CPU. It has no prompt: hints fix
     * spellings afterwards (the app's services/spelling.ts). */
    val nano = ModelPin("nano", gpu = false, prompt = false, strict = true, "cohere-transcribe-2.0-nano-q8_0", 527_797_280L,
      "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
      "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q8_0.gguf")

    /** Whisper with its encoder on the phone's NPU: Whisper's file for the decoder (and its hints), and Qualcomm's
     * encoder ([EncoderPin.whisperNpu]), on phones it's built for ([npuSupported]). */
    val whisperNpu = EncoderPin.whisperNpu.let {
      ModelPin("whisperNpu", gpu = true, prompt = true, strict = false, it.name, it.size, it.key, it.url, encoder = it)
    }

    val all = listOf(whisper, nano, whisperSmall, whisperNpu)
    /** The models that are one GGUF file each (ModelStore); Whisper on the NPU downloads its encoder (EncoderStore). */
    val files = all.filter { it.encoder == null }
    fun named(id: String) = all.firstOrNull { it.id == id }

    /** Model files in the models folder that belong to none of [all] (an earlier pin's, a removed model's such as
     * Cohere nano, or the voice benchmark's Q5_K_M, which took 620 MB), and NPU encoder folders of an earlier pin:
     * deleted on startup, so nothing is kept that dictation can't read. */
    fun leftovers(names: List<String>): List<String> {
      val ours = all.flatMap { listOf(it.fileName, it.partName) }
      return names.filter { n ->
        n !in ours && (n.startsWith(EncoderPin.PREFIX) ||
          (n.startsWith("whisper-") || n.startsWith("cohere-")) && (n.endsWith(".gguf") || n.endsWith(".part") || n.endsWith(".tmp")))
      }
    }

    /**
     * Whether Whisper on the NPU can run here: Qualcomm's encoder is compiled for one NPU, the Hexagon v75 of the
     * Snapdragon 8 Gen 3 (SM8650, code name pineapple), and its libraries are arm64. [socModel] is Build.SOC_MODEL
     * (the S24 Ultra says SM8650), [board] Build.BOARD.
     */
    fun npuSupported(abis: List<String>, socModel: String?, board: String?) =
      "arm64-v8a" in abis && (socModel?.uppercase()?.startsWith("SM8650") == true || board.equals("pineapple", ignoreCase = true))

    /** Whether ggml's OpenCL engine has kernels for this phone's GPU: Adreno (Qualcomm) or Intel's. `Build.SOC_MANUFACTURER`
     * isn't a single spelling (`"Qualcomm"`, `"Qualcomm Technologies, Inc."`, `"QTI"`), so compare by name. A Mali GPU
     * (MediaTek and the like) is rejected by ggml, so harns skips the GPU probe there and runs the CPU engine directly. */
    fun gpuSupported(manufacturer: String?): Boolean {
      val maker = manufacturer?.trim()?.lowercase().orEmpty()
      return maker.contains("qualcomm") || maker == "qti" || maker.contains("intel")
    }

    /** Whether this phone can load the GPU engine. An NPU-capable Snapdragon does too: Whisper on the NPU loads through
     * the GPU library's `loadNpu`, so excluding the GPU there would silently fall back to the CPU. */
    fun gpuEngineUsable(manufacturer: String?, npu: Boolean): Boolean = npu || gpuSupported(manufacturer)

    fun hex(digest: ByteArray) = digest.joinToString("") { "%02x".format(it) }

    /** Only Hugging Face and its CDNs, over HTTPS on the default port, with no credentials in the address: a redirect
     * anywhere else ends the download (as Hex's). */
    fun allowed(url: URL): Boolean {
      val host = url.host.lowercase()
      return safe(url) && (host == "huggingface.co" || host.endsWith(".cdn.hf.co") || host == "cas-bridge.xethub.hf.co")
    }

    /** HTTPS on the default port, with no credentials in the address. */
    fun safe(url: URL) = url.protocol == "https" && url.userInfo == null && url.port in listOf(-1, 443)

    /** A Wi-Fi-first download waits on a network that charges for data, unless the person allowed mobile data (either
     * for this download or in Settings › Speech to text). With no network at all it goes ahead and fails, saying there's no connection. */
    fun waitsForWifi(mobileDataChosen: Boolean, unmetered: Boolean?, allowMobileData: Boolean = false) =
      !(mobileDataChosen || allowMobileData) && unmetered == false
  }
}
