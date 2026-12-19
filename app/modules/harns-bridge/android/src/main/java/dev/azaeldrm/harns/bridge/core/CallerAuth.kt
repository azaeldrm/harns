package dev.azaeldrm.harns.bridge.core

import java.security.MessageDigest

/** The one app the bridge answers. */
const val HOXUS = "com.hoxus.android"

/** What Android knows about apps, as far as the check needs it. */
interface Packages {
  fun ofUid(uid: Int): List<String>
  /** The certificates `pkg` is signed with now (DER); empty when it isn't installed. */
  fun signers(pkg: String): List<ByteArray>
}

/** The fingerprint the person allowed, kept by the app; null while the bridge is off. */
interface PinStore { var pinned: String? }

/** The certificates' SHA-256 as lowercase hex; several signers give all of theirs, sorted, joined by "+". Null for none. */
fun fingerprint(certs: List<ByteArray>): String? = certs
  .map { c -> MessageDigest.getInstance("SHA-256").digest(c).joinToString("") { "%02x".format(it) } }
  .sorted().joinToString("+").ifEmpty { null }

/**
 * Who may call the bridge: an app whose UID owns Hoxus's package and which is signed with exactly the certificate pinned
 * when the person allowed it. The UID comes from Binder, so it can't be claimed; the name alone proves nothing, since
 * any app may be installed as com.hoxus.android where Hoxus isn't.
 */
class CallerAuth(private val packages: Packages, private val pin: PinStore) {
  fun installed(): String? = fingerprint(packages.signers(HOXUS))
  fun pinned(): String? = pin.pinned
  /** Pins the installed Hoxus; false when there is none. */
  fun allow(): Boolean { pin.pinned = installed() ?: return false; return true }
  fun revoke() { pin.pinned = null }

  /** Why this caller is refused, or null when it may call. The app and its key are checked before the setting is told. */
  fun refusal(uid: Int, callingPackage: String?): String? {
    if (HOXUS !in packages.ofUid(uid) || (callingPackage != null && callingPackage != HOXUS)) return "Only Hoxus may call harns"
    val allowed = pin.pinned ?: return "Turn on Allow Hoxus voice control in harns's Settings"
    if (installed() != allowed) return "Hoxus is signed with another key than the one allowed: allow it again in harns's Settings"
    return null
  }
}
