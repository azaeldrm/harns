package dev.azaeldrm.harns.voice

import android.app.Activity
import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

/**
 * One speech model on this phone: its pinned file ([pin]) in the app's private no-backup files, downloaded
 * only when the person asks (Settings › Voice input), Wi-Fi first, resumable, and checked against its SHA-256 before
 * it's used. Adapted from Hex's ModelStore (github.com/anomalyco/hex, MIT; see the module's NOTICE): the same
 * transfer, resume, Wi-Fi wait and delete-while-downloading rules, one store per model.
 */
internal class ModelStore(private val pin: ModelPin) {
  enum class Problem { Connection, Server, Space }
  sealed interface State {
    data object Absent : State
    data object Ready : State
    data class Loading(val percent: Int) : State
    /** On a network that charges for data: it starts by itself on Wi-Fi, or now with [download] (mobileData). */
    data object WaitingForWifi : State
    data class Failed(val problem: Problem) : State
  }
  private class Failure(val problem: Problem) : Exception()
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
  fun installed(context: Context) = File(dir(context), pin.fileName).takeIf { it.isFile && it.length() == pin.size }
  /** Bytes on the phone: the model, or what's downloaded of it so far. */
  fun bytes(context: Context) = installed(context)?.length() ?: part(context).takeIf { it.isFile }?.length() ?: 0L

  /** [installed], once its contents match the pinned SHA-256 (hashed the first time in each process, on the caller's
   * thread). A file that doesn't is deleted, so Settings offers the download again. */
  fun verified(context: Context): File? {
    val file = installed(context) ?: return null
    if (checked == file) return file
    val digest = MessageDigest.getInstance("SHA-256")
    val read = runCatching { file.inputStream().use { input -> pump(input) { buffer, count -> digest.update(buffer, 0, count) } } }.isSuccess
    if (read && pin.matches(file.length(), digest.digest())) { checked = file; return file }
    synchronized(this) { file.delete(); if (!running) state = State.Absent }
    return null
  }

  /** Removes the file and any partial download, stopping a transfer in progress. */
  @Synchronized fun delete(context: Context) {
    generation++
    running = false
    waiting = false
    checked = null
    File(dir(context), pin.fileName).delete(); part(context).delete()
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
    if (ModelPin.waitsForWifi(choices(app).getBoolean(choice, false), unmetered(app))) {
      waiting = true; state = State.WaitingForWifi; watchNetwork(app); return
    }
    running = true; waiting = false
    val mine = generation
    val part = part(app)
    state = State.Loading(pin.percent(part.length()))
    Thread({
      val result = try {
        val resumed = part.length() > 0
        // A resumed file that fails the checksum is discarded and fetched once more from the start.
        if (transfer(app, part, mine) || resumed && transfer(app, part, mine)) State.Ready else State.Failed(Problem.Server)
      } catch (_: Deleted) { null }
      catch (e: Failure) { State.Failed(e.problem) }
      catch (_: IOException) { State.Failed(if (dir(app).usableSpace < 8_000_000) Problem.Space else Problem.Connection) }
      catch (_: Exception) { State.Failed(Problem.Server) }
      synchronized(this) {
        if (generation != mine) return@synchronized // deleted while it ran
        running = false
        when {
          result == null -> state = State.Absent
          // Wi-Fi went away mid-download, or harns went to the background (Android closes its connections): it waits,
          // and carries on when harns is in front again on a network it may use.
          result == State.Failed(Problem.Connection) && (started == 0 || ModelPin.waitsForWifi(choices(app).getBoolean(choice, false), unmetered(app))) -> {
            waiting = true; state = if (started == 0) result else State.WaitingForWifi
            watchNetwork(app)
          }
          else -> state = result
        }
      }
    }, "harns ${pin.id} download").start()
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

  /** Opens the model at [from] bytes; null when the server says nothing is left to send. Redirects are followed by
   * hand, each checked against [ModelPin.allowed]. */
  private fun open(from: Long): HttpsURLConnection? {
    var target = URL(pin.url)
    repeat(6) {
      if (!ModelPin.allowed(target)) throw Failure(Problem.Server)
      val http = target.openConnection() as HttpsURLConnection
      try {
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
}
