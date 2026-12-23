package dev.azaeldrm.harns.ssh

import android.content.Context
import java.io.File
import java.security.SecureRandom
import java.util.Base64

/**
 * The key harns's settings and chat cache are encrypted with in builds that run agents on the phone, whose programs can
 * read and write harns's files but can't reach the Keystore (harns-phone's jail.c). What harns must be able to trust is
 * therefore kept as the presence of a key in the Keystore, not in a file: that the settings are in the encrypted store,
 * and that the person chose to start over, so an empty store isn't damage.
 */
class DataKey(private val context: Context) {
  private val prefs = context.getSharedPreferences("harns-data", Context.MODE_PRIVATE)
  private val seal = Seal("harns-data")
  private val moved = Seal("harns-data-moved")
  private val fresh = Seal("harns-data-fresh")
  private val stores = File(context.filesDir, "mmkv")

  /** The key, or null when there is none or it can't be opened; never a new one, which couldn't read what's there. */
  @Synchronized
  fun get(): String? = prefs.getString("key", null)?.let { sealed ->
    try { seal.open(sealed).decodeToString() } catch (_: Exception) { null }
  }

  /** Makes a new key: for a store about to be made. 32 characters, the longest MMKV takes. */
  @Synchronized
  fun renew() {
    val made = Base64.getEncoder().encodeToString(ByteArray(24).also { SecureRandom().nextBytes(it) })
    prefs.edit().putString("key", seal.close(made.toByteArray())).commit()
  }

  var isMoved: Boolean
    get() = moved.exists
    set(on) { if (on) moved.key() else { moved.delete(); prefs.edit().clear().commit() } }

  var isFresh: Boolean
    get() = fresh.exists
    set(on) { if (on) fresh.key() else fresh.delete() }

  /**
   * Deletes an MMKV store's files. MMKV's own delete also frees the store, and react-native-mmkv calls into every store
   * opened in this run each time the app comes to the front, which then crashes; without its files it stays usable.
   */
  fun deleteStore(id: String) = files(id).forEach { it.delete() }

  /** Copies a store's files, unless an earlier copy still waits: MMKV throws away what it can't read as it opens it. */
  fun copyStore(id: String, to: String) {
    if (files(to).any { it.exists() }) return
    for ((from, copy) in files(id).zip(files(to))) if (from.exists()) from.copyTo(copy)
  }

  /**
   * Moves files of harns's folder, with the sealed key that may open them, into `damaged/<time>`. The Keystore keeps
   * the key that seals it, so what was set aside can still be recovered.
   */
  fun setAside(paths: List<String>) {
    val aside = File(context.filesDir, "damaged/${System.currentTimeMillis()}")
    val there = paths.map { File(context.filesDir, it) }.filter { it.exists() }
    if (there.isEmpty() || !aside.mkdirs()) return
    for (file in there) file.renameTo(File(aside, file.name))
    prefs.getString("key", null)?.let { File(aside, "key").writeText(it) }
  }

  private fun files(id: String) = listOf(File(stores, id), File(stores, "$id.crc"))
}
