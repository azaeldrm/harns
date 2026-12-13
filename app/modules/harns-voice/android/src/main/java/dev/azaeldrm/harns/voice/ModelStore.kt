package dev.azaeldrm.harns.voice

import android.app.Activity
import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream
import javax.net.ssl.HttpsURLConnection

/**
 * One speech model on this phone: its pinned file ([pin]) in the app's private no-backup files, downloaded
 * only when the person asks (Settings › Voice input), Wi-Fi first, resumable, and checked against its SHA-256 before
 * it's used. Adapted from Hex's ModelStore (github.com/anomalyco/hex, MIT; see the module's NOTICE): the same
 * transfer, resume, Wi-Fi wait and delete-while-downloading rules, one store per model.
 *
 * An NPU model's store keeps its encoder instead ([ModelPin.encoder]): either a folder of files taken out of
 * Qualcomm's zip by HTTP Range requests ([transferZip], Whisper on NPU) or individual pinned ONNX parts downloaded
 * directly ([transferFiles], Cohere 2B on NPU), each checked against its SHA-256. Its decoder GGUF lives in
 * [ModelPin.decoderPin]'s own store.
 */
internal class ModelStore(private val pin: ModelPin) {
  /** [Unavailable]: what's published no longer matches the pin (or a hosting placeholder is still in place). */
  enum class Problem { Connection, Server, Space, Unavailable }
  sealed interface State {
    data object Absent : State
    data object Ready : State
    data class Loading(val percent: Int) : State
    /** On a network that charges for data: it starts by itself on Wi-Fi, or now with [download] (mobileData). */
    data object WaitingForWifi : State
    data class Failed(val problem: Problem) : State
  }
  private class Failure(val problem: Problem) : Exception()
  private val encoder = pin.encoder
  private class Deleted : Exception()

  @Volatile var state: State = State.Absent
    // only a change is told: a listener that reads the state back would otherwise be told again by its own read,
    // without end
    private set(value) { if (field == value) return; field = value; onChange?.invoke(value) }
  /** Told every change of [state] (from the download's thread too). */
  @Volatile var onChange: ((State) -> Unit)? = null

  private var running = false
  private var waiting = false
  private var watching = false
  private var started = 0
  /** Bumped by [delete], so a transfer in progress stops and leaves nothing behind. */
  @Volatile private var generation = 0
  /** The file checked against its SHA-256 in this process, so it's hashed once, not at every load. */
  @Volatile private var checked: File? = null

  private fun dir(context: Context) = context.applicationContext.noBackupFilesDir
  private fun part(context: Context) = File(dir(context), pin.partName)
  private fun target(context: Context) = File(dir(context), pin.fileName)
  /** The model's file, or the encoder's folder with every file at its exact size. */
  fun installed(context: Context) = target(context).takeIf { f ->
    when (val enc = encoder) {
      null -> f.isFile && f.length() == pin.size
      is EncoderPin -> f.isDirectory && enc.files.all { File(f, it.file).let { e -> e.isFile && e.length() == it.size } }
      is DirectEncoderPin -> f.isDirectory && enc.files.all { File(f, it.file).let { e -> e.isFile && e.length() == it.size } }
    }
  }
  /** Whether a multi-file encoder staging folder holds migrated files from a previous pin awaiting a small update. */
  fun isPendingUpdate(context: Context): Boolean {
    val enc = encoder as? DirectEncoderPin ?: return false
    return installed(context) == null && enc.isPendingUpdate(part(context))
  }

  /** Bytes on the phone: the model, or what's downloaded of it so far (for zip encoders, its compressed bytes counted
   * as their share of the unpacked size, so the progress and the size agree). */
  fun bytes(context: Context): Long {
    if (installed(context) != null) return pin.size
    val part = part(context)
    return when (val enc = encoder) {
      null -> part.takeIf { it.isFile }?.length() ?: 0L
      is EncoderPin -> enc.files.sumOf { f -> File(part, f.file).takeIf { it.isFile && it.length() == f.size }?.length() ?: (File(part, f.file + ".z").length() * f.size / f.compressedSize) }
      is DirectEncoderPin -> enc.files.sumOf { f -> File(part, f.file).takeIf { it.isFile && it.length() == f.size }?.length() ?: (File(part, f.file + ".part").takeIf { it.isFile }?.length()?.coerceAtMost(f.size) ?: 0L) }
    }
  }

  /** [installed], once its contents match the pinned SHA-256 (hashed the first time in each process, on the caller's
   * thread). A file that doesn't is deleted, so Settings offers the download again. */
  fun verified(context: Context): File? {
    val file = installed(context) ?: return null
    if (checked == file) return file
    val good = when (val enc = encoder) {
      null -> sha256(file)?.let { pin.matches(file.length(), it) } == true
      is EncoderPin -> enc.files.all { f -> File(file, f.file).let { e -> sha256(e)?.let { f.matches(e.length(), it) } == true } }
      is DirectEncoderPin -> enc.files.all { f -> File(file, f.file).let { e -> sha256(e)?.let { f.matches(e.length(), it) } == true } }
    }
    if (good) { checked = file; return file }
    synchronized(this) { file.deleteRecursively(); if (!running) state = State.Absent }
    return null
  }

  private fun sha256(file: File): ByteArray? {
    val digest = MessageDigest.getInstance("SHA-256")
    return runCatching { file.inputStream().use { input -> pump(input) { buffer, count -> digest.update(buffer, 0, count) } } }
      .map { digest.digest() }.getOrNull()
  }

  /** Removes the file and any partial download, stopping a transfer in progress. */
  @Synchronized fun delete(context: Context) {
    generation++
    running = false
    waiting = false
    checked = null
    target(context).deleteRecursively(); part(context).deleteRecursively()
    choices(context).edit().remove(choice).apply()
    state = State.Absent
  }

  @Synchronized fun refresh(context: Context) {
    watchForeground(context)
    if (installed(context) != null) state = State.Ready
    else if (state == State.Ready) state = State.Absent
  }

  /** The person's choice to download on mobile data, kept until the file is installed or deleted, so a download that
   * resumes later doesn't wait for Wi-Fi again. */
  private val choice = if (pin == ModelPin.whisper) "mobileData" else "mobileData-${pin.id}" // Whisper's was there first
  private fun choices(context: Context) = context.applicationContext.getSharedPreferences("harns-voice", Context.MODE_PRIVATE)

  /** Starts (or resumes) the download; [mobileData] chooses mobile data for it, else it waits for Wi-Fi on one. */
  @Synchronized fun download(context: Context, mobileData: Boolean = false) {
    val app = context.applicationContext
    if (mobileData) choices(app).edit().putBoolean(choice, true).apply()
    watchForeground(app)
    if (installed(app) != null) { state = State.Ready; return }
    if (running) return
    if (ModelPin.waitsForWifi(choices(app).getBoolean(choice, false), unmetered(app), allowMobileData(app))) {
      waiting = true; state = State.WaitingForWifi; watchNetwork(app); return
    }
    running = true; waiting = false
    val mine = generation
    val part = part(app)
    state = State.Loading(pin.percent(bytes(app)))
    Thread({
      val startedAt = SystemClock.elapsedRealtime()
      val result = try {
        when (val enc = encoder) {
          is EncoderPin -> {
            // A file that fails its checksum is fetched once more from the start; twice means it isn't what was pinned.
            if (transferZip(app, part, mine, enc) || transferZip(app, part, mine, enc)) State.Ready else State.Failed(Problem.Unavailable)
          }
          is DirectEncoderPin -> {
            if (transferFiles(app, part, mine, enc) || transferFiles(app, part, mine, enc)) State.Ready else State.Failed(Problem.Unavailable)
          }
          null -> {
            val resumed = part.length() > 0
            // A resumed file that fails the checksum is discarded and fetched once more from the start.
            if (transfer(app, part, mine) || resumed && transfer(app, part, mine)) State.Ready else State.Failed(Problem.Server)
          }
        }
      } catch (_: Deleted) { null }
      catch (e: Failure) { State.Failed(e.problem) }
      catch (_: IOException) { State.Failed(if (dir(app).usableSpace < 8_000_000) Problem.Space else Problem.Connection) }
      catch (_: Exception) { State.Failed(Problem.Server) }
      if (result == State.Ready) {
        val elapsedMs = maxOf(1L, SystemClock.elapsedRealtime() - startedAt)
        val mbPerSec = (pin.size / 1_000_000.0) / (elapsedMs / 1000.0)
        Log.i("harns-voice", "download complete: model=${pin.id} bytes=${pin.size} download_ms=$elapsedMs rate_MBps=%.1f".format(mbPerSec))
      }
      synchronized(this) {
        if (generation != mine) return@synchronized // deleted while it ran
        running = false
        when {
          result == null -> state = State.Absent
          // what's published isn't what was pinned: drop partial downloads (for DirectEncoderPin, keep already-verified shared files)
          result == State.Failed(Problem.Unavailable) -> {
            if (encoder is DirectEncoderPin) part.listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() }
            else part.deleteRecursively()
            state = result
          }
          // Wi-Fi went away mid-download, or harns went to the background (Android closes its connections): it waits,
          // and carries on when harns is in front again on a network it may use.
          result == State.Failed(Problem.Connection) && (started == 0 || ModelPin.waitsForWifi(choices(app).getBoolean(choice, false), unmetered(app), allowMobileData(app))) -> {
            waiting = true; state = if (started == 0) result else State.WaitingForWifi
            watchNetwork(app)
          }
          else -> state = result
        }
      }
    }, "harns ${pin.id} download").start()
  }

  /** Resumes a download that was waiting for Wi-Fi (e.g. when the person turns on "Download on mobile data"). */
  @Synchronized fun resumeIfWaiting(context: Context) {
    val app = context.applicationContext
    if (waiting && !running && installed(app) == null) download(app)
  }

  /** Returns false, after deleting the partial file, when the finished file fails the checksum. */
  private fun transfer(app: Context, part: File, mine: Int): Boolean {
    owned(mine) { if (part.length() > pin.size) part.delete() }
    if (dir(app).usableSpace <= pin.size - part.length() + 8_000_000) throw Failure(Problem.Space)
    val digest = MessageDigest.getInstance("SHA-256")
    var total = part.length()
    if (total > 0) part.inputStream().use { input -> pump(input) { buffer, count -> digest.update(buffer, 0, count) } }
    var http = open(total)
    if (total > 0 && if (http == null) total < pin.size else http.responseCode == 206 && !pin.resumes(http.getHeaderField("Content-Range"), total)) {
      http?.disconnect(); owned(mine) { part.delete() }; total = 0; digest.reset()
      http = open(0) ?: throw Failure(Problem.Server)
    }
    if (http != null) try {
      if (http.responseCode == 200) { total = 0; digest.reset() }
      http.inputStream.use { input ->
        owned(mine) { FileOutputStream(part, total > 0) }.use { output ->
          var shown = -1
          pump(input) { buffer, count ->
            total += count
            if (total > pin.size) throw Failure(Problem.Server)
            digest.update(buffer, 0, count)
            owned(mine) {
              output.write(buffer, 0, count)
              val percent = pin.percent(total)
              if (percent != shown) { shown = percent; state = State.Loading(percent) }
            }
          }
          output.fd.sync()
        }
      }
    } finally { http.disconnect() }
    if (total < pin.size) throw IOException("Model download ended early")
    if (!pin.matches(total, digest.digest())) { owned(mine) { part.delete() }; return false }
    synchronized(this) {
      if (generation != mine) throw Deleted()
      val file = File(dir(app), pin.fileName)
      Files.move(part.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
      checked = file
      choices(app).edit().remove(choice).apply()
    }
    return true
  }

  /**
   * The encoder's files out of Qualcomm's zip: its directory from the archive's end, then for each pinned file only its
   * compressed bytes, kept in `<file>.z` in the part folder so a stopped download carries on with a Range request,
   * then unpacked and checked against its SHA-256. Every reply must be the exact range asked of an archive of the pinned
   * size; anything else that the server says about the file (gone, moved, changed) makes it [Problem.Unavailable].
   * Returns false, after deleting that file's bytes, when an unpacked file fails its checksum.
   */
  private fun transferZip(app: Context, part: File, mine: Int, pin: EncoderPin): Boolean {
    owned(mine) { if (part.isFile) part.delete(); part.mkdirs() }
    val tailFrom = maxOf(0L, pin.zipSize - Zip.TAIL)
    val directory = Zip.directory(range(pin, tailFrom, pin.zipSize - 1), pin.zipSize) ?: throw Failure(Problem.Unavailable)
    val entries = Zip.entries(range(pin, directory.offset, directory.offset + directory.size - 1), directory.count)
    val located = entries?.let(pin::locate) ?: throw Failure(Problem.Unavailable)
    val left = located.filter { (f, _) -> File(part, f.file).length() != f.size }
    val need = left.sumOf { (f, _) -> f.compressedSize - File(part, f.file + ".z").length().coerceAtMost(f.compressedSize) + f.size }
    if (dir(app).usableSpace <= need + 8_000_000) throw Failure(Problem.Space)
    var fetched = located.sumOf { (f, _) -> if (File(part, f.file).length() == f.size) f.compressedSize else File(part, f.file + ".z").length().coerceAtMost(f.compressedSize) }
    for ((f, e) in left) {
      val start = Zip.dataStart(range(pin, e.headerOffset, minOf(pin.zipSize - 1, e.headerOffset + Zip.headerLength(e) - 1)), e)
        ?: throw Failure(Problem.Unavailable)
      val packed = File(part, f.file + ".z")
      owned(mine) { if (packed.length() > f.compressedSize) packed.delete() }
      if (packed.length() < f.compressedSize) {
        val from = start + packed.length()
        val http = open(pin, from, start + f.compressedSize - 1)
        try {
          var shown = -1
          http.inputStream.use { input ->
            owned(mine) { FileOutputStream(packed, true) }.use { output ->
              pump(input) { buffer, count ->
                if (packed.length() + count > f.compressedSize) throw Failure(Problem.Unavailable)
                owned(mine) {
                  output.write(buffer, 0, count)
                  fetched += count
                  val percent = pin.percent(fetched)
                  if (percent != shown) { shown = percent; state = State.Loading(percent) }
                }
              }
              output.fd.sync()
            }
          }
        } finally { http.disconnect() }
        if (packed.length() < f.compressedSize) throw IOException("Encoder download ended early")
      }
      // unpack: raw deflate, as the zip stores it
      val unpacked = File(part, f.file + ".tmp")
      val digest = MessageDigest.getInstance("SHA-256")
      var length = 0L
      owned(mine) { unpacked.delete() }
      InflaterInputStream(packed.inputStream().buffered(), Inflater(true), 128 * 1024).use { input ->
        owned(mine) { FileOutputStream(unpacked) }.use { output ->
          pump(input) { buffer, count ->
            length += count
            if (length > f.size) throw Failure(Problem.Unavailable)
            digest.update(buffer, 0, count)
            owned(mine) { output.write(buffer, 0, count) }
          }
          output.fd.sync()
        }
      }
      if (!f.matches(length, digest.digest())) { owned(mine) { packed.delete(); unpacked.delete() }; return false }
      owned(mine) {
        Files.move(unpacked.toPath(), File(part, f.file).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        packed.delete()
      }
    }
    synchronized(this) {
      if (generation != mine) throw Deleted()
      File(part, DirectEncoderPin.MIGRATED_MARKER).delete()
      val folder = target(app)
      folder.deleteRecursively()
      Files.move(part.toPath(), folder.toPath(), StandardCopyOption.ATOMIC_MOVE)
      checked = folder
      choices(app).edit().remove(choice).apply()
    }
    return true
  }

  /**
   * Direct multi-file encoder download (Cohere 2B ONNX parts): resumable per file inside [part], checked against each
   * file's exact size and SHA-256. Fails immediately with [Problem.Unavailable] while the hosting URL is a placeholder.
   */
  private fun transferFiles(app: Context, part: File, mine: Int, direct: DirectEncoderPin): Boolean {
    if (!direct.configured) throw Failure(Problem.Unavailable)
    owned(mine) {
      if (part.isFile) part.delete()
      part.mkdirs()
      direct.migrateReusable(dir(app))
    }
    val left = direct.files.filter { f -> File(part, f.file).let { !it.isFile || it.length() != f.size } }
    val need = left.sumOf { f -> f.size - File(part, f.file + ".part").length().coerceAtMost(f.size) }
    if (dir(app).usableSpace <= need + 8_000_000) throw Failure(Problem.Space)
    var doneBytes = direct.files.sumOf { f ->
      if (File(part, f.file).let { it.isFile && it.length() == f.size }) f.size
      else File(part, f.file + ".part").length().coerceAtMost(f.size)
    }
    var shown = -1
    for (f in left) {
      val dst = File(part, f.file)
      val partial = File(part, f.file + ".part")
      owned(mine) {
        dst.parentFile?.mkdirs()
        if (partial.length() > f.size) { doneBytes -= partial.length().coerceAtMost(f.size); partial.delete() }
      }
      val digest = MessageDigest.getInstance("SHA-256")
      var total = partial.length()
      if (total > 0) partial.inputStream().use { input -> pump(input) { buffer, count -> digest.update(buffer, 0, count) } }
      var http = openDirect(direct, direct.urlFor(f), total)
      if (total > 0 && if (http == null) total < f.size else http.responseCode == 206 && !direct.resumes(http.getHeaderField("Content-Range"), total, f.size)) {
        http?.disconnect()
        owned(mine) { doneBytes -= total; partial.delete() }
        total = 0; digest.reset()
        http = openDirect(direct, direct.urlFor(f), 0) ?: throw Failure(Problem.Unavailable)
      }
      if (http != null) try {
        if (http.responseCode == 200) { doneBytes -= total; total = 0; digest.reset() }
        http.inputStream.use { input ->
          owned(mine) {
            File(part, DirectEncoderPin.MIGRATED_MARKER).delete()
            FileOutputStream(partial, total > 0)
          }.use { output ->
            pump(input) { buffer, count ->
              total += count
              if (total > f.size) throw Failure(Problem.Unavailable)
              digest.update(buffer, 0, count)
              owned(mine) {
                output.write(buffer, 0, count)
                doneBytes += count
                val percent = direct.percent(doneBytes)
                if (percent != shown) { shown = percent; state = State.Loading(percent) }
              }
            }
            output.fd.sync()
          }
        }
      } finally { http.disconnect() }
      if (total < f.size) throw IOException("Encoder download ended early")
      if (!f.matches(total, digest.digest())) { owned(mine) { partial.delete() }; return false }
      owned(mine) {
        Files.move(partial.toPath(), dst.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
      }
    }
    synchronized(this) {
      if (generation != mine) throw Deleted()
      File(part, DirectEncoderPin.MIGRATED_MARKER).delete()
      val folder = target(app)
      folder.deleteRecursively()
      Files.move(part.toPath(), folder.toPath(), StandardCopyOption.ATOMIC_MOVE)
      checked = folder
      choices(app).edit().remove(choice).apply()
    }
    return true
  }

  /** Opens one file of a [DirectEncoderPin] at [from] bytes over HTTPS; redirects checked against [DirectEncoderPin.allowed]. */
  private fun openDirect(direct: DirectEncoderPin, url: String, from: Long): HttpsURLConnection? {
    var target = URL(url)
    val sslFactory = ModelTls.socketFactory()
    repeat(6) {
      if (!direct.allowed(target)) throw Failure(Problem.Unavailable)
      val http = target.openConnection() as HttpsURLConnection
      try {
        if (sslFactory != null) http.sslSocketFactory = sslFactory
        http.instanceFollowRedirects = false
        http.connectTimeout = 15_000; http.readTimeout = 45_000
        http.setRequestProperty("User-Agent", "harns-model-download/1")
        http.setRequestProperty("Accept-Encoding", "identity")
        if (from > 0) http.setRequestProperty("Range", "bytes=$from-")
        when (http.responseCode) {
          200, 206 -> return http
          416 -> { http.disconnect(); return null }
          301, 302, 303, 307, 308 -> target = URL(target, http.getHeaderField("Location") ?: throw Failure(Problem.Unavailable))
          403, 404, 410 -> throw Failure(Problem.Unavailable)
          else -> throw Failure(Problem.Server)
        }
      } catch (e: Exception) { http.disconnect(); throw e }
      http.disconnect()
    }
    throw Failure(Problem.Server)
  }

  /** Bytes [from]..[to] of the encoder's zip, read whole (its directory and headers: small). */
  private fun range(pin: EncoderPin, from: Long, to: Long): ByteArray {
    val http = open(pin, from, to)
    try { return http.inputStream.use { it.readBytes() }.also { if (it.size.toLong() != to - from + 1) throw IOException("Short range") } }
    finally { http.disconnect() }
  }

  /** Opens bytes [from]..[to] of the encoder's zip: a 206 for exactly that range of an archive of the pinned size, or
   * [Problem.Unavailable] when the server says the file is gone, moved elsewhere, or a different size. */
  private fun open(pin: EncoderPin, from: Long, to: Long): HttpsURLConnection {
    var target = URL(pin.url)
    repeat(6) {
      if (!pin.allowed(target)) throw Failure(Problem.Unavailable)
      val http = target.openConnection() as HttpsURLConnection
      try {
        http.instanceFollowRedirects = false
        http.connectTimeout = 15_000; http.readTimeout = 45_000
        http.setRequestProperty("User-Agent", "harns-model-download/1")
        http.setRequestProperty("Accept-Encoding", "identity")
        http.setRequestProperty("Range", "bytes=$from-$to")
        when (http.responseCode) {
          206 -> if (Zip.ranged(http.getHeaderField("Content-Range"), from, to, pin.zipSize)) return http else throw Failure(Problem.Unavailable)
          301, 302, 303, 307, 308 -> target = URL(target, http.getHeaderField("Location") ?: throw Failure(Problem.Unavailable))
          // gone, private, or no longer that size
          403, 404, 410, 416 -> throw Failure(Problem.Unavailable)
          else -> throw Failure(Problem.Server)
        }
      } catch (e: Exception) { http.disconnect(); throw e }
      http.disconnect()
    }
    throw Failure(Problem.Server)
  }

  /** Runs [action] on the part file only while [mine] is still the current download, under the same lock as
   * [delete]: a transfer it stopped throws [Deleted] here, so it never touches a newer download's file. */
  private fun <T> owned(mine: Int, action: () -> T): T = synchronized(this) {
    if (generation != mine) throw Deleted()
    action()
  }

  private inline fun pump(input: InputStream, each: (ByteArray, Int) -> Unit) {
    val buffer = ByteArray(128 * 1024)
    while (true) {
      val count = input.read(buffer)
      if (count == -1) break
      each(buffer, count)
    }
  }

  /** Opens the model at [from] bytes over HTTPS; null when the server says nothing is left to send. Redirects are
   * followed by hand, each checked against [ModelPin.allowedFor]. */
  private fun open(from: Long): HttpsURLConnection? {
    if (pin == ModelPin.cohere2b && !CohereNpu.encoder.configured) throw Failure(Problem.Unavailable)
    var target = URL(pin.url)
    val sslFactory = if (pin == ModelPin.cohere2b) ModelTls.socketFactory() else null
    repeat(6) {
      if (!ModelPin.allowedFor(pin, target)) throw Failure(if (pin == ModelPin.cohere2b) Problem.Unavailable else Problem.Server)
      val http = target.openConnection() as HttpsURLConnection
      try {
        if (sslFactory != null) http.sslSocketFactory = sslFactory
        http.instanceFollowRedirects = false
        http.connectTimeout = 15_000; http.readTimeout = 45_000
        // Android's default user agent names the phone model and OS build.
        http.setRequestProperty("User-Agent", "harns-model-download/1")
        http.setRequestProperty("Accept-Encoding", "identity")
        if (from > 0) http.setRequestProperty("Range", "bytes=$from-")
        when (http.responseCode) {
          200, 206 -> return http
          416 -> { http.disconnect(); return null }
          301, 302, 303, 307, 308 -> target = URL(target, http.getHeaderField("Location") ?: throw Failure(Problem.Server))
          else -> throw Failure(Problem.Server)
        }
      } catch (e: Exception) { http.disconnect(); throw e }
      http.disconnect()
    }
    throw Failure(Problem.Server)
  }

  /** Whether the network costs nothing per byte, as Android judges it: true on most Wi-Fi, false on mobile data or a
   * phone's hotspot, null with no network. */
  private fun unmetered(context: Context): Boolean? {
    val connectivity = context.getSystemService(ConnectivityManager::class.java) ?: return null
    return connectivity.getNetworkCapabilities(connectivity.activeNetwork ?: return null)?.let(::unmetered)
  }
  private fun unmetered(capabilities: NetworkCapabilities) = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
    capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED)

  private var network: ConnectivityManager.NetworkCallback? = null
  /** While it waits, an unmetered network starts it again if harns is in front. */
  private fun watchNetwork(app: Context) {
    if (network != null) return
    val connectivity = app.getSystemService(ConnectivityManager::class.java) ?: return
    network = object : ConnectivityManager.NetworkCallback() {
      override fun onCapabilitiesChanged(changed: Network, capabilities: NetworkCapabilities) {
        if (unmetered(capabilities)) synchronized(this@ModelStore) { if (waiting && !running && started > 0) download(app) }
      }
    }.also { runCatching { connectivity.registerDefaultNetworkCallback(it) } }
  }

  /** A started download keeps its partial file and carries on whenever harns is in front again (Android closes a
   * backgrounded app's connections; a swipe from recents ends the process, and the next start resumes it). */
  private fun watchForeground(context: Context) {
    if (watching) return
    val app = context.applicationContext as? Application ?: return
    watching = true
    app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        synchronized(this@ModelStore) {
          if (started++ == 0 && !running && waiting && installed(activity) == null) download(activity)
        }
      }
      override fun onActivityStopped(activity: Activity) { synchronized(this@ModelStore) { started = maxOf(0, started - 1) } }
      override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
      override fun onActivityResumed(activity: Activity) = Unit
      override fun onActivityPaused(activity: Activity) = Unit
      override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
      override fun onActivityDestroyed(activity: Activity) = Unit
    })
    // registered from JS, so after harns's activity started: it's in front now
    started = 1
  }

  companion object {
    private const val ALLOW_MOBILE_DATA = "allowMobileData"

    fun setAllowMobileData(context: Context, allow: Boolean) {
      context.applicationContext.getSharedPreferences("harns-voice", Context.MODE_PRIVATE)
        .edit().putBoolean(ALLOW_MOBILE_DATA, allow).apply()
    }

    fun allowMobileData(context: Context): Boolean =
      context.applicationContext.getSharedPreferences("harns-voice", Context.MODE_PRIVATE)
        .getBoolean(ALLOW_MOBILE_DATA, false)
  }
}
