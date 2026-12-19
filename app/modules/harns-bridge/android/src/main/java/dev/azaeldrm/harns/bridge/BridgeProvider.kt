package dev.azaeldrm.harns.bridge

import android.content.ContentProvider
import android.content.ContentValues
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactApplication
import dev.azaeldrm.harns.bridge.core.failure

/**
 * The way in for Hoxus: `call(method, JSON)` at content://dev.azaeldrm.harns.bridge answers with a Bundle whose "json" is
 * the envelope (src/services/bridge.ts). It holds no data: everything else a provider can do does nothing.
 */
class BridgeProvider : ContentProvider() {
  override fun onCreate() = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
    val ctx = context ?: return reply(failure("error", "harns isn't ready"))
    val uid = Binder.getCallingUid()
    // callingPackage throws when the name a caller gives isn't its UID's
    val refusal = try { Bridge.auth(ctx).refusal(uid, callingPackage) } catch (_: SecurityException) { "Only Hoxus may call harns" }
    if (refusal != null) return reply(failure("unauthorized", refusal))
    val identity = Binder.clearCallingIdentity()
    try {
      return reply(Bridge.calls.run(method, arg ?: "{}", ::boot))
    } finally {
      Binder.restoreCallingIdentity(identity)
    }
  }

  /** Starts JS without a screen, as a headless task does; nothing when it's already starting. index.ts then listens. */
  private fun boot() {
    val app = context?.applicationContext as? ReactApplication ?: return
    Handler(Looper.getMainLooper()).post { app.reactHost?.start() }
  }

  private fun reply(json: String) = Bundle().apply { putString("json", json) }

  override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?) = null
  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?) = 0
}
