package dev.azaeldrm.harns.voice

import java.io.File
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.Locale

/** One direct-downloaded file in a multi-part NPU encoder, pinned by relative path [file], exact [size] and lowercase [sha256]. */
internal data class DirectFilePin(val file: String, val size: Long, val sha256: String) {
  /** Whether a finished file is this one: its exact size and SHA-256 (hex, any case). */
  fun matches(length: Long, digest: ByteArray) = length == size && ModelPin.hex(digest) == sha256.lowercase()
}

/**
 * Multi-file NPU encoder downloaded directly from [baseUrl], resumable per file and checked against each
 * file's exact size and SHA-256. Pure, unit-tested. While [baseUrl] is a placeholder host (`.invalid`), [configured]
 * is false and [allowed] refuses every target so downloads fail immediately with Problem.Unavailable.
 *
 * Hosts must be HTTPS on the default port ([ModelPin.safe]).
 */
internal class DirectEncoderPin(
  override val name: String,
  private val baseUrlProvider: () -> String,
  val files: List<DirectFilePin>,
) : EncoderSpec {
  constructor(name: String, baseUrl: String, files: List<DirectFilePin>) : this(name, { baseUrl }, files)

  val baseUrl: String get() = baseUrlProvider()

  override val size get() = files.sumOf { it.size }
  /** Short 16-hex key hashing all pinned file paths and SHA-256s so any pin change gets a fresh folder. Hex-encoded here,
   * not with ModelPin.hex: ModelPin's own initializer reads [CohereNpu.encoder], so touching ModelPin while CohereNpu is
   * initializing (HarnsVoiceModule configures the host first) would leave the encoder null and crash the app at start. */
  override val key: String = run {
    val digest = MessageDigest.getInstance("SHA-256")
    for (f in files) digest.update("${f.file}:${f.size}:${f.sha256.lowercase()}\n".toByteArray(Charsets.UTF_8))
    digest.digest().joinToString("") { "%02x".format(it) }.take(16)
  }
  override val folderName get() = "$name-$key"
  override val partName get() = "$name-$key.part"

  /** False while [baseUrl] is a placeholder (`.invalid`) or not HTTPS on the default port ([ModelPin.safe]). */
  override val configured: Boolean get() = runCatching {
    val u = URL(baseUrl)
    val host = u.host.lowercase()
    host.isNotEmpty() && !host.endsWith(".invalid") && host != "invalid" && ModelPin.safe(u)
  }.getOrDefault(false)

  /** Full URL for one pinned [file] relative to [baseUrl]. */
  fun urlFor(file: DirectFilePin) = "${baseUrl.trimEnd('/')}/${file.file.trimStart('/')}"

  /** Only the configured host over HTTPS on the default port (plus Hugging Face CDNs when hosted on Hugging Face). */
  fun allowed(target: URL): Boolean {
    if (!configured) return false
    val base = runCatching { URL(baseUrl) }.getOrNull() ?: return false
    if (!ModelPin.safe(target)) return false
    val baseHost = base.host.lowercase()
    val host = target.host.lowercase()
    return host == baseHost || (baseHost == "huggingface.co" && ModelPin.allowed(target))
  }

  /** Progress of [fetched] bytes across all pinned files, kept under 100 until every file is verified. */
  fun percent(fetched: Long) = if (size <= 0L) 0 else (fetched.coerceIn(0, size) * 100 / size).toInt().coerceAtMost(99)

  /** Whether a 206 reply continues one partial file at [from] bytes to the end of [fileSize]. */
  fun resumes(contentRange: String?, from: Long, fileSize: Long) = contentRange == "bytes $from-${fileSize - 1}/$fileSize"

  /**
   * Reuses already-downloaded, SHA-256-verified files (e.g. shared `part0..3.weights.data`) from any earlier encoder
   * folder (`$name-*`) in [rootDir] by moving them atomically into [partName] when [folderName] isn't installed yet.
   * Runs before leftovers cleanup so upgrading the graph pin only downloads the new small ONNX graphs without
   * re-downloading the 2.14 GB shared weights or disturbing partial `.part` files. Returns the number of files moved.
   */
  fun migrateReusable(rootDir: File): Int = synchronized(CohereNpu) {
    val target = File(rootDir, folderName)
    if (target.isDirectory && files.all { f -> File(target, f.file).let { it.isFile && it.length() == f.size } }) return 0
    val oldDirs = rootDir.listFiles()?.filter { d ->
      d.isDirectory && d.name.startsWith("$name-") && d.name != folderName && d.name != partName
    }.orEmpty()
    if (oldDirs.isEmpty()) return 0
    val part = File(rootDir, partName)
    var moved = 0
    for (f in files) {
      val dst = File(part, f.file)
      if (dst.isFile && dst.length() == f.size) continue
      val candidate = oldDirs.map { File(it, f.file) }.firstOrNull { src ->
        src.isFile && src.length() == f.size && sha256(src)?.let { f.matches(src.length(), it) } == true
      } ?: continue
      part.mkdirs()
      dst.parentFile?.mkdirs()
      try {
        Files.move(candidate.toPath(), dst.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
      } catch (_: Exception) {
        Files.move(candidate.toPath(), dst.toPath(), StandardCopyOption.REPLACE_EXISTING)
      }
      moved++
    }
    if (moved > 0) runCatching { File(part, MIGRATED_MARKER).createNewFile() }
    moved
  }

  /**
   * Whether [partDir] holds complete files migrated from an earlier pin while the new pin's missing files have never
   * been started yet (0 bytes on disk, no partial `.part` files). Distinguishes a pin update (`Update · <missing>`)
   * from a genuinely interrupted download (`Paused` / `Resume`).
   */
  fun isPendingUpdate(partDir: File): Boolean {
    if (!partDir.isDirectory || !File(partDir, MIGRATED_MARKER).isFile) return false
    var anyComplete = false
    var anyMissing = false
    for (f in files) {
      val dst = File(partDir, f.file)
      val partial = File(partDir, f.file + ".part")
      if (partial.isFile && partial.length() > 0) return false
      if (dst.isFile && dst.length() == f.size) anyComplete = true else anyMissing = true
    }
    return anyComplete && anyMissing
  }

  companion object {
    /** Marker written in [partName] when verified files are migrated from a previous pin; deleted once download writes bytes. */
    const val MIGRATED_MARKER = ".migrated"
  }

  private fun sha256(file: File): ByteArray? = runCatching {
    val digest = MessageDigest.getInstance("SHA-256")
    val buf = ByteArray(128 * 1024)
    file.inputStream().use { input ->
      while (true) {
        val n = input.read(buf)
        if (n == -1) break
        digest.update(buf, 0, n)
      }
    }
    digest.digest()
  }.getOrNull()
}

/** Static mel window bucket for Cohere Transcribe 2.0 (2B) shared-weights ONNX encoder parts (single 30 s window). */
internal enum class CohereBucket(
  val prefix: String,
  val label: String,
  val maxSeconds: Int,
  val melFrames: Int,
  val sub0Frames: Int,
  val sub1Frames: Int,
  val encFrames: Int,
) {
  B30S("b3", "30s", 30, 3001, 1501, 751, 376);

  companion object {
    /** Smallest available bucket whose static mel window fits [melFrames], or null when none fits. */
    fun choose(melFrames: Int, available: List<CohereBucket> = entries): CohereBucket? {
      if (melFrames <= 0) return null
      return available.sortedBy { it.melFrames }.firstOrNull { melFrames <= it.melFrames }
    }
  }
}

/**
 * Cohere Transcribe 2.0 (2B) NPU encoder pin (W8A16 ONNX parts compiled on-device to QNN EPContext binaries) and its
 * cache-key helpers. Pure, unit-tested.
 */
internal object CohereNpu {
  const val PREFIX = "cohere-npu-encoder-"
  const val CACHE_PREFIX = "cohere-npu-ctx-"

  /** Must match the Maven pins in src/main/cpp/CMakeLists.txt so a runtime upgrade invalidates cached QNN contexts. */
  const val QNN_RUNTIME_VERSION = "2.52.0"
  const val ORT_VERSION = "1.29.0"
  /** QNN's graph finalization optimization mode the contexts are compiled with: 3, or the four parts no longer fit together
   * on QNN 2.52. Must match kFinalizationMode in npu_encoder.cpp, so contexts compiled another way are never read. */
  const val QNN_FINALIZATION_MODE = "3"
  /** Room Prepare needs for what it writes: 2.8 GB of compiled contexts, measured on the S24 Ultra. */
  const val PREPARE_BYTES = 2_900_000_000L

  /** Why Prepare can't start with [usable] bytes free and [compiled] already written by an interrupted run; null if it can. */
  fun lacksSpaceToPrepare(usable: Long, compiled: Long): String? {
    val needed = PREPARE_BYTES - compiled
    return if (usable >= needed) null else "needs %.1f GB free".format(Locale.US, maxOf(needed, 100_000_000L) / 1e9)
  }

  /** Placeholder host used when no local `app/model-host.local` was supplied at build time. */
  const val DEFAULT_HOST = "https://cohere-models.invalid"

  /**
   * Hosting base URL for Cohere 2B W8A16 ONNX parts and stripped decoder GGUF.
   * Defaults to [DEFAULT_HOST] (unconfigured); [HarnsVoiceModule] sets it from `BuildConfig.COHERE_HOST`
   * (populated at build time from the gitignored `app/model-host.local` file).
   */
  @Volatile var host: String = DEFAULT_HOST
    private set

  /** Configures the Cohere 2B model host (falls back to [DEFAULT_HOST] when blank). */
  fun configureHost(raw: String?) {
    val trimmed = raw?.trim()?.trimEnd('/').orEmpty()
    host = trimmed.ifEmpty { DEFAULT_HOST }
  }

  /** Cache folder name for on-device compiled QNN context binaries; changes on pin, QNN, ORT, finalization mode or
   * Android OS update. */
  fun cacheDirName(pinKey: String, qnnVersion: String, ortVersion: String, buildFingerprint: String, mode: String = QNN_FINALIZATION_MODE): String {
    val digest = MessageDigest.getInstance("SHA-256")
      .digest("$pinKey|$qnnVersion|$ortVersion|$mode|$buildFingerprint".toByteArray(Charsets.UTF_8))
    return "$CACHE_PREFIX${ModelPin.hex(digest).take(16)}"
  }

  /**
   * Pinned W8A16 shared-weights ONNX encoder bundle for Cohere Transcribe 2.0 (2B) flat in one folder (8 files,
   * 2,147,309,952 bytes / 2.15 GB): 4 bucket graphs (`b3` = 30 s; `b3_part0..3.onnx`, 8.32 MB total) referencing
   * 4 shared weight files (`part0..3.weights.data`, 2.14 GB total), derived from
   * CohereLabs/cohere-transcribe-2.0 (Apache-2.0). First use compiles the single 30 s window into QNN EPContext
   * binaries (`ep.context_enable=1`, `enable_htp_fp16_precision=1`, no CPU fallback) and keeps it permanently
   * resident; audio longer than 30 s is chunked into <=30 s pieces without swapping or reloading.
   */
  val encoder = DirectEncoderPin(
    name = PREFIX.removeSuffix("-"),
    baseUrlProvider = { host },
    files = listOf(
      // b3: 30 s bucket (T_mel = 3001, T_full = 376)
      DirectFilePin("b3_part0.onnx", 2_084_844L, "2fbf215667a88f05b757cc84e28f03ae064d48f9f20371c880067b28c90deb22"),
      DirectFilePin("b3_part1.onnx", 1_581_278L, "e9904142be8236ce91528cd8c034c195e5e58f0be1b3a944401650015e41c807"),
      DirectFilePin("b3_part2.onnx", 1_512_872L, "1d130258639ff8f38155f1bf320ee5f63e3a8cabf0f031687d156737f038b9fe"),
      DirectFilePin("b3_part3.onnx", 3_142_926L, "815cc3d1668c6c6f2b8a034dcb2aff6fb32f5eee30bc192295b5a5eec95d3ebb"),
      // Shared external weights referenced by b3 (byte-identical across upgrades)
      DirectFilePin("part0.weights.data", 619_492_352L, "d737fe84851208fe0301c06578c3dff831327939abc144860ea6f257bffa0c02"),
      DirectFilePin("part1.weights.data", 511_466_240L, "d9926828c3993dbe3f8734e03d3bcb62c5bdfca54abfeb03afd05c535e970646"),
      DirectFilePin("part2.weights.data", 496_808_960L, "bf32f6e2af4b00bea537cb4635638201997e8689d3296a95f2f81efd2a0e53eb"),
      DirectFilePin("part3.weights.data", 511_220_480L, "a96292e54118a519536e9c6b839c4b42f2c4e556d7b8e024ba6e792f4b5e939e"),
    ),
  )
}
