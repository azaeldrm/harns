package dev.azaeldrm.harns.ssh

import dev.azaeldrm.harns.ssh.core.HostKey
import dev.azaeldrm.harns.ssh.core.Link
import dev.azaeldrm.harns.ssh.core.PhoneKey
import dev.azaeldrm.harns.ssh.core.SshCore
import dev.azaeldrm.harns.ssh.core.SshFailure
import dev.azaeldrm.harns.ssh.core.Tailnet
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import kotlin.system.exitProcess

/** harns's SSH for JS: the phone's key, host-key probing, password-once bootstrap and exec links (bytes as Base64). */
class HarnsSshModule : Module() {
  private val links = ConcurrentHashMap<String, Link>()
  private val vault by lazy { Vault(appContext.reactContext ?: throw CodedException("no_context", "No Android context", null)) }

  private val dataKey by lazy { DataKey(ctx) }

  @Volatile private var headlessTask: Int? = null
  private val ctx get() = appContext.reactContext ?: throw CodedException("no_context", "No Android context", null)

  /**
   * React Native pauses JS timers in the background unless a headless task runs; the watcher holds one open while it
   * watches, so reconnects and the policy keep ticking (the task's JS side waits until the watch ends).
   */
  private fun startHeadless() = UiThreadUtil.runOnUiThread {
    val rc = appContext.reactContext as? ReactContext ?: return@runOnUiThread
    if (headlessTask?.let { HeadlessJsTaskContext.getInstance(rc).isTaskRunning(it) } == true) return@runOnUiThread
    headlessTask = try { HeadlessJsTaskContext.getInstance(rc).startTask(HeadlessJsTaskConfig("HarnsWatch", Arguments.createMap(), 0, true)) } catch (_: Exception) { null }
  }

  private fun finishHeadless() {
    val id = headlessTask ?: return
    headlessTask = null
    val rc = appContext.reactContext as? ReactContext ?: return
    HeadlessJsTaskContext.getInstance(rc).finishTask(id)
  }

  private fun <T> coded(block: () -> T): T = try { block() } catch (e: SshFailure) { throw CodedException(e.code, e.message, e) }

  override fun definition() = ModuleDefinition {
    Name("HarnsSsh")
    Events("onData", "onClosed", "onWatcherStopped", "onNotificationAction")

    OnCreate {
      appContext.reactContext?.let { Notifications.channels(it) }
      WatcherService.onStopped = { reason -> finishHeadless(); sendEvent("onWatcherStopped", mapOf("reason" to reason)) }
      Notifications.onAction = { id, action -> sendEvent("onNotificationAction", mapOf("id" to id, "action" to action)) }
    }

    Function("isTailscaleUp") { Tailnet.isUp() }

    AsyncFunction("ensureKey") { comment: String ->
      coded { mapOf("publicKey" to PhoneKey.line(vault.phoneKey().second, comment)) }
    }

    Function("dataKey") { dataKey.get() }
    Function("renewDataKey") { dataKey.renew() }
    Function("isDataMoved") { dataKey.isMoved }
    Function("setDataMoved") { moved: Boolean -> dataKey.isMoved = moved }
    Function("isDataFresh") { dataKey.isFresh }
    Function("setDataFresh") { fresh: Boolean -> dataKey.isFresh = fresh }
    Function("deleteStore") { id: String -> dataKey.deleteStore(id) }
    Function("copyStore") { id: String, to: String -> dataKey.copyStore(id, to) }
    Function("setAside") { paths: List<String> -> dataKey.setAside(paths) }
    Function("quit") { exitProcess(0) }

    AsyncFunction("probeHostKey") { host: String, port: Int ->
      coded { SshCore.probeHostKey(host, port).let { mapOf("alg" to it.alg, "key" to it.key, "sha256" to it.sha256) } }
    }

    AsyncFunction("bootstrap") { host: String, port: Int, user: String, password: String, alg: String, key: String, comment: String ->
      coded {
        val (pair, pub) = vault.phoneKey()
        SshCore.bootstrap(host, port, user, password.toCharArray(), HostKey(alg, key), pair, PhoneKey.line(pub, comment))
      }
    }

    AsyncFunction("openLink") { id: String, host: String, port: Int, user: String, alg: String, key: String, command: String ->
      coded {
        links.remove(id)?.close()
        val (pair, _) = vault.phoneKey()
        val link = SshCore.openLink(host, port, user, HostKey(alg, key), pair, command,
          { bytes -> sendEvent("onData", mapOf("id" to id, "data" to Base64.getEncoder().encodeToString(bytes))) },
          { reason -> links.remove(id); sendEvent("onClosed", mapOf("id" to id, "reason" to reason)) })
        links[id] = link
      }
    }

    Function("write") { id: String, base64: String ->
      coded { (links[id] ?: throw SshFailure("closed", "No link $id")).write(Base64.getDecoder().decode(base64)) }
    }

    AsyncFunction("close") { id: String -> links.remove(id)?.close() }

    // Debug builds use this to prove a secret never reached disk: how many files under the app's data dir contain it.
    AsyncFunction("debugScanDataDir") { needle: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction -1
      // only in debuggable builds: a release build never scans its own data dir for a caller
      if ((ctx.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) return@AsyncFunction -1
      val root = ctx.dataDir
      val bytes = needle.toByteArray()
      root.walkTopDown().filter { it.isFile && it.length() < 32L * 1024 * 1024 }.count { f ->
        val data = try { f.readBytes() } catch (_: Exception) { ByteArray(0) }
        data.size >= bytes.size && (0..data.size - bytes.size).any { i -> bytes.indices.all { data[i + it] == bytes[it] } }
      }
    }

    // ─── Watcher and notifications (SPEC §5.6) ───
    AsyncFunction("startWatcher") { machines: Int, maxHours: Double ->
      val i = WatcherService.intent(ctx, WatcherService.ACTION_START)
        .putExtra(WatcherService.EXTRA_MACHINES, machines).putExtra(WatcherService.EXTRA_MAX_MS, (maxHours * 3_600_000).toLong())
      try { ContextCompat.startForegroundService(ctx, i) } catch (e: Exception) { throw CodedException("watcher_not_allowed", e.message, e) }
      startHeadless()
    }
    Function("updateWatcher") { machines: Int ->
      if (WatcherService.state.running) ctx.startService(WatcherService.intent(ctx, WatcherService.ACTION_UPDATE).putExtra(WatcherService.EXTRA_MACHINES, machines))
    }
    AsyncFunction("stopWatcher") {
      if (WatcherService.state.running) ctx.startService(WatcherService.intent(ctx, WatcherService.ACTION_END))
      finishHeadless()
    }
    Function("isWatching") { WatcherService.state.running }

    Function("notify") { id: String, channel: String, title: String, body: String, link: String, yes: String?, no: String? ->
      Notifications.post(ctx, id, channel, title, body, link, yes, no)
    }
    Function("clearNotification") { id: String -> Notifications.cancel(ctx, id) }

    Function("isIgnoringBatteryOptimizations") { (ctx.getSystemService(PowerManager::class.java))?.isIgnoringBatteryOptimizations(ctx.packageName) ?: true }
    Function("requestIgnoreBatteryOptimizations") {
      ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    OnDestroy {
      links.values.forEach { it.close() }; links.clear()
      WatcherService.onStopped = null
      Notifications.onAction = null
    }
  }
}
