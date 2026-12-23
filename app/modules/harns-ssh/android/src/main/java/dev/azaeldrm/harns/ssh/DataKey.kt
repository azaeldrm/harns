package dev.azaeldrm.harns.ssh

import android.content.Context
import java.io.File
import java.security.SecureRandom
import java.util.Base64

/**
 * The key harns's settings and chat cache are encrypted with in builds that run agents on the phone, whose programs can
 * read and write harns's files but can't reach the Keystore (harns-phone's jail.c).
 */
class DataKey(private val context: Context) {
  private val prefs = context.getSharedPreferences("harns-data", Context.MODE_PRIVATE)
  private val seal = Seal("harns-data")
  private val moved = Seal("harns-data-moved")

  /** 32 characters, the longest key MMKV takes; a new one when there is none, or its sealed copy was damaged. */
  @Synchronized
  fun get(): String {
    prefs.getString("key", null)?.let { sealed -> try { return seal.open(sealed).decodeToString() } catch (_: Exception) { /* damaged */ } }
    val made = Base64.getEncoder().encodeToString(ByteArray(24).also { SecureRandom().nextBytes(it) })
    prefs.edit().putString("key", seal.close(made.toByteArray())).commit()
    return made
  }

  /**
   * Deletes an MMKV store's files. MMKV's own delete also frees the store, and react-native-mmkv calls into every store
   * opened in this run each time the app comes to the front, which then crashes; without its files it stays usable.
   */
  fun deleteStore(id: String) {
    for (name in listOf(id, "$id.crc")) File(context.filesDir, "mmkv/$name").delete()
  }

  /**
   * Whether the settings are in the encrypted store. Kept as a key in the Keystore rather than in a file: an agent could
   * otherwise delete the encrypted settings and leave plain ones of its own for harns to take in.
   */
  var isMoved: Boolean
    get() = moved.exists
    set(on) { if (on) moved.key() else { moved.delete(); prefs.edit().clear().commit(); seal.delete() } }
}
