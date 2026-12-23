package dev.azaeldrm.harns.ssh

import android.content.Context
import dev.azaeldrm.harns.ssh.core.PhoneKey
import java.security.KeyPair
import java.util.Base64

/**
 * The phone's ed25519 key at rest: its 32-byte seed sealed with an AES-GCM key that lives in the Android Keystore and
 * never leaves it (the Keystore can't hold ed25519 itself on every device), the public key in the clear. A copy of the
 * app's files signs in nowhere. Approach as in Ovis's SshVault (MIT).
 */
class Vault(context: Context) {
  private val prefs = context.getSharedPreferences("harns-ssh", Context.MODE_PRIVATE)
  private val seal = Seal("harns-ssh-vault")

  @Synchronized
  fun phoneKey(): Pair<KeyPair, ByteArray> {
    val sealed = prefs.getString("seed", null)
    val pub = prefs.getString("pub", null)
    if (sealed != null && pub != null) {
      val publicKey = Base64.getDecoder().decode(pub)
      return PhoneKey.keyPair(seal.open(sealed), publicKey) to publicKey
    }
    val made = PhoneKey.generate()
    prefs.edit().putString("seed", seal.close(made.seed)).putString("pub", Base64.getEncoder().encodeToString(made.publicKey)).commit()
    return PhoneKey.keyPair(made.seed, made.publicKey) to made.publicKey
  }
}
