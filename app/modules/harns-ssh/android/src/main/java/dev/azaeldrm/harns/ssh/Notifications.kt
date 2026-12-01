package dev.azaeldrm.harns.ssh

import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * harns's notifications (SPEC §5.6): "needs-you" (high importance) when an agent waits on the person, with Yes / No that
 * need the phone unlocked and Open into its chat; "agent-done" (high, its own notification per agent) when one finishes;
 * "watching" for the watcher's notification, which Android requires while it runs: minimum importance, so it has no
 * status-bar icon and sits collapsed at the bottom of the shade, never above an agent's.
 */
object Notifications {
  /** The small icon's tint in the shade: the theme's muted grey (#9a9fa2), not an accent. */
  val ICON_GRAY: Int = 0xFF9A9FA2.toInt()
  const val NEEDS_YOU = "needs-you"
  /** Channel ids carry a version: Android fixes a channel's importance when it's first made, so a change needs a new id. */
  const val DONE = "agent-done.v2"
  const val WATCHING = "watching.v2"
  /** Channels earlier versions made, removed so the person's settings list only the current ones. */
  private val OLD_CHANNELS = listOf("agent-done", "watching")

  /** The channel for what JS asks for ("needs-you", "agent-done"). */
  fun channelFor(name: String) = when (name) { "agent-done" -> DONE; "watching" -> WATCHING; else -> name }
  const val ACTION = "dev.azaeldrm.harns.notification.ACTION"

  /** Told when Yes or No is tapped (after unlock): (notification id, "yes" | "no"). Null when JS isn't running. */
  @Volatile var onAction: ((String, String) -> Unit)? = null

  fun channels(ctx: Context) {
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    nm.createNotificationChannel(NotificationChannel(NEEDS_YOU, "Needs you", NotificationManager.IMPORTANCE_HIGH).apply { description = "An agent is waiting on you" })
    nm.createNotificationChannel(NotificationChannel(DONE, "Agent finished", NotificationManager.IMPORTANCE_HIGH).apply { description = "An agent finished its turn" })
    nm.createNotificationChannel(NotificationChannel(WATCHING, "Watching", NotificationManager.IMPORTANCE_MIN).apply { description = "While harns watches busy agents in the background (Android requires it)"; setShowBadge(false) })
    for (old in OLD_CHANNELS) nm.deleteNotificationChannel(old)
  }

  fun notifyId(id: String) = id.hashCode() and 0x3fffffff

  /**
   * Each notification's own group. Android bundles an app's ungrouped notifications (One UI from two on) under a
   * summary that shows whichever is on top, which buried a needs-you question under "watching"; a group per
   * notification keeps every question in the shade on its own.
   */
  fun groupFor(channel: String, id: String) = "harns.$channel.$id"

  /** Posts (or replaces) notification `id`; `yes`/`no` are button labels, null for none. */
  fun post(ctx: Context, id: String, asked: String, title: String, body: String, link: String, yes: String?, no: String?) {
    val channel = channelFor(asked)
    val open = PendingIntent.getActivity(ctx, notifyId(id), Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(ctx.packageName),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val b = NotificationCompat.Builder(ctx, channel)
      .setSmallIcon(R.drawable.harns_notification)
      .setColor(ICON_GRAY)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(if (channel == NEEDS_YOU) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
      .setPriority(NotificationCompat.PRIORITY_HIGH) // both surface on their own (Android < 8 reads this; 8+ the channel)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE) // the lock screen shows that one needs you, not what it asks
      .setAutoCancel(true)
      .setGroup(groupFor(channel, id))
      .setContentIntent(open)
    for ((key, label) in listOfNotNull(yes?.let { "yes" to it }, no?.let { "no" to it })) {
      val pi = PendingIntent.getBroadcast(ctx, notifyId(id) * 2 + if (key == "yes") 0 else 1,
        Intent(ctx, NotificationActionReceiver::class.java).setAction(ACTION).putExtra("id", id).putExtra("action", key).putExtra("link", link)
          .putExtra("channel", channel).putExtra("title", title),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      b.addAction(NotificationCompat.Action.Builder(0, label, pi).setAuthenticationRequired(true).build())
    }
    b.addAction(0, "Open", open)
    try { NotificationManagerCompat.from(ctx).notify(notifyId(id), b.build()) } catch (_: SecurityException) { /* notifications not allowed */ }
  }

  fun cancel(ctx: Context, id: String) = NotificationManagerCompat.from(ctx).cancel(notifyId(id))
}

/**
 * Yes / No from a needs-you notification: answered by the running app. The buttons require unlock (minSdk 31), and the
 * receiver also refuses while the phone is locked. If harns isn't running, Android 12+ won't let a receiver open an
 * activity (notification trampolines), so the notification is re-posted without buttons: tapping it opens the chat.
 */
class NotificationActionReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val id = intent.getStringExtra("id") ?: return
    val action = intent.getStringExtra("action") ?: return
    if (ctx.getSystemService(KeyguardManager::class.java)?.isDeviceLocked == true) return
    val handler = Notifications.onAction
    if (handler != null) { handler(id, action); return }
    Notifications.post(ctx, id, intent.getStringExtra("channel") ?: Notifications.NEEDS_YOU, intent.getStringExtra("title") ?: "harns",
      "Open harns to answer", intent.getStringExtra("link") ?: "harns://", null, null)
  }
}
