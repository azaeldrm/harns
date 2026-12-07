package dev.azaeldrm.harns.share

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * What another app shared into harns (Android's share sheet): files and photos copied into the app's cache, and any
 * text. The share opens MainActivity (cold start: its launch intent; running: a new intent); JS takes it once.
 */
class HarnsShareModule : Module() {
  @Volatile private var pending: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("HarnsShare")
    Events("onShare")

    OnCreate {
      // a cold start from the share sheet: the launch intent is the share
      appContext.currentActivity?.intent?.takeIf { isShare(it) }?.let { pending = it }
    }

    OnNewIntent { intent ->
      if (isShare(intent)) {
        pending = intent
        sendEvent("onShare", emptyMap<String, Any>())
      }
    }

    /** The waiting share, once (null when there is none): `files` copied to the cache, and `text`. */
    AsyncFunction("take") {
      val intent = pending ?: appContext.currentActivity?.intent?.takeIf { isShare(it) } ?: return@AsyncFunction null
      pending = null
      // the activity keeps its launch intent; mark it read so a reload doesn't share it twice
      appContext.currentActivity?.let { a -> if (a.intent === intent || isShare(a.intent)) a.intent = Intent(Intent.ACTION_MAIN) }
      val ctx = appContext.reactContext ?: return@AsyncFunction null
      val files = uris(intent).map { copy(ctx, it) }
      val text = listOfNotNull(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
        .filter { it.isNotBlank() }.distinct().joinToString("\n")
      if (files.isEmpty() && text.isEmpty()) null else mapOf("files" to files, "text" to text)
    }
  }

  private fun isShare(i: Intent?) = i?.action == Intent.ACTION_SEND || i?.action == Intent.ACTION_SEND_MULTIPLE

  @Suppress("DEPRECATION")
  private fun uris(i: Intent): List<Uri> {
    val out = linkedSetOf<Uri>()
    if (i.action == Intent.ACTION_SEND_MULTIPLE) {
      val list = if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
      list?.let { out.addAll(it) }
    } else {
      val one = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
      one?.let { out.add(it) }
    }
    i.clipData?.let { c -> for (n in 0 until c.itemCount) c.getItemAt(n).uri?.let { out.add(it) } }
    return out.toList()
  }

  /** One shared file copied into cache/shared (its name kept), or why it couldn't be. */
  private fun copy(ctx: Context, uri: Uri): Map<String, Any?> {
    var name = uri.lastPathSegment?.substringAfterLast('/') ?: "shared"
    // only what another app grants through a content provider: a file:// path would be opened as harns, so any app
    // could share harns's own private files (its keys, its database) out to a machine
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return mapOf("name" to name.replace(Regex("[/\\\\\u0000]"), "_"), "mime" to null, "error" to "no access")
    var size = -1L
    try {
      ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { c.getString(it) }?.let { name = it }
          c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
        }
      }
    } catch (_: Exception) {}
    name = name.replace(Regex("[/\\\\\u0000]"), "_").ifBlank { "shared" }
    val mime = ctx.contentResolver.getType(uri)
    name = named(name, mime)
    if (size > MAX_BYTES) return mapOf("name" to name, "mime" to mime, "bytes" to size.toDouble(), "error" to "too large")
    return try {
      val dir = File(ctx.cacheDir, "shared").apply { mkdirs() }
      val out = File(dir, "${System.currentTimeMillis()}-$name")
      val copied = ctx.contentResolver.openInputStream(uri)?.use { input -> out.outputStream().use { input.copyTo(it) } } ?: throw IllegalStateException("unreadable")
      if (copied > MAX_BYTES) { out.delete(); return mapOf("name" to name, "mime" to mime, "bytes" to copied.toDouble(), "error" to "too large") }
      mapOf("uri" to Uri.fromFile(out).toString(), "name" to name, "mime" to mime, "bytes" to copied.toDouble())
    } catch (_: SecurityException) {
      // the sharing app didn't grant read access (a real share sheet does)
      mapOf("name" to name, "mime" to mime, "error" to "no access")
    } catch (_: Exception) {
      mapOf("name" to name, "mime" to mime, "error" to "unreadable")
    }
  }

  /**
   * A name an agent can tell apart: some providers (Samsung's gallery) give only a media id ("1000243597"), so a bare
   * number becomes "photo-…" / "file-…", and a name without an extension gets the one its type has.
   */
  private fun named(name: String, mime: String?): String {
    val ext = mime?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
    val base = if (name.matches(Regex("\\d+"))) "${if (mime?.startsWith("image/") == true) "photo" else "file"}-$name" else name
    return if (ext != null && !base.contains('.')) "$base.$ext" else base
  }

  companion object {
    /** hc's terminal.put carries the file as Base64 in one JSON message; past this a share is refused, not sent. */
    const val MAX_BYTES = 25L * 1024 * 1024
  }
}
