package dev.azaeldrm.harns.ssh

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import dev.azaeldrm.harns.ssh.core.WatchState
import dev.azaeldrm.harns.ssh.core.watchingTitle

/**
 * Keeps harns alive while agents are busy and the app is in the background (SPEC §5.6): a `dataSync` foreground service
 * with the persistent "harns · watching N machines" notification and its Stop, and a partial wake lock held only while
 * watching. The SSH links themselves stay in this process (SshCore); the module keeps JS timers running with a headless
 * task for as long as this runs.
 */
class WatcherService : Service() {
  companion object {
    const val ACTION_START = "dev.azaeldrm.harns.watch.START"
    const val ACTION_UPDATE = "dev.azaeldrm.harns.watch.UPDATE"
    /** From the notification's Stop. */
    const val ACTION_STOP = "dev.azaeldrm.harns.watch.STOP"
    /** From JS: the policy says stop. */
    const val ACTION_END = "dev.azaeldrm.harns.watch.END"
    const val EXTRA_MACHINES = "machines"
    const val EXTRA_MAX_MS = "maxMs"
    private const val NOTE_ID = 0x4a52
    val state = WatchState()
    /** Told when this side stops the watch ("stopped" by the person, "max" at the cap, "timeout" by Android). */
    @Volatile var onStopped: ((String) -> Unit)? = null

    fun intent(ctx: Context, action: String) = Intent(ctx, WatcherService::class.java).setAction(action)
  }

  private val handler = Handler(Looper.getMainLooper())
  private var wake: PowerManager.WakeLock? = null
  private val capCheck = Runnable { if (state.expired(SystemClock.elapsedRealtime())) end("max") }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> {
        val now = SystemClock.elapsedRealtime()
        state.start(now, intent.getIntExtra(EXTRA_MACHINES, 1), intent.getLongExtra(EXTRA_MAX_MS, 4 * 3_600_000L))
        val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        ServiceCompat.startForeground(this, NOTE_ID, note(), type)
        val left = state.remainingMs(now)
        if (wake == null) {
          wake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "harns:watch").apply {
            setReferenceCounted(false)
            acquire(left)
          }
        }
        handler.removeCallbacks(capCheck)
        handler.postDelayed(capCheck, left)
      }
      ACTION_UPDATE -> if (state.running) {
        state.update(intent.getIntExtra(EXTRA_MACHINES, state.machines))
        NotificationManagerCompat.from(this).notify(NOTE_ID, note())
      }
      ACTION_STOP -> end("stopped")
      ACTION_END -> end(null)
      else -> if (!state.running) stopSelf() // restarted by the system without a watch: nothing to do
    }
    return START_NOT_STICKY
  }

  /** Android 15 limits dataSync services; at that limit, stop the same way the cap does. */
  override fun onTimeout(startId: Int, fgsType: Int) { end("timeout") }

  override fun onDestroy() {
    handler.removeCallbacks(capCheck)
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    if (state.stop()) onStopped?.invoke("destroyed")
    super.onDestroy()
  }

  private fun end(reason: String?) {
    handler.removeCallbacks(capCheck)
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    val was = state.stop()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
    if (was && reason != null) onStopped?.invoke(reason)
  }

  private fun note(): Notification {
    val stop = PendingIntent.getService(this, 1, intent(this, ACTION_STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val open = PendingIntent.getActivity(this, 2, Intent(Intent.ACTION_VIEW, Uri.parse("harns://")).setPackage(packageName),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return NotificationCompat.Builder(this, Notifications.WATCHING)
      .setSmallIcon(R.drawable.harns_notification)
      .setColor(Notifications.ICON_GRAY)
      .setContentTitle(watchingTitle(state.machines))
      .setContentText("Tells you when an agent needs you")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setShowWhen(false)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      // its own group: ungrouped, Android bundles it with needs-you notifications and shows this one on top
      .setGroup(Notifications.groupFor(Notifications.WATCHING, "service"))
      .setContentIntent(open)
      .addAction(0, "Stop", stop)
      .build()
  }
}
