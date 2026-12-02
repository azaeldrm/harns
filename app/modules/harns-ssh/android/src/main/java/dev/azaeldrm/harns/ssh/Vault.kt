package dev.azaeldrm.harns.ssh

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import dev.azaeldrm.harns.ssh.core.PhoneKey
import java.security.KeyPair
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The phone's ed25519 key at rest: its 32-byte seed sealed with an AES-GCM key that lives in the Android Keystore and
 * never leaves it (the Keystore can't hold ed25519 itself on every device), the public key in the clear. A copy of the
 * app's files signs in nowhere. Approach as in Ovis's SshVault (MIT).
 */
class Vault(context: Context) {
  private val prefs = context.getSharedPreferences("harns-ssh", Context.MODE_PRIVATE)

  @Synchronized
  fun phoneKey(): Pair<KeyPair, ByteArray> {
    val sealed = prefs.getString("seed", null)
    val pub = prefs.getString("pub", null)
    if (sealed != null && pub != null) {
      val publicKey = Base64.getDecoder().decode(pub)
      return PhoneKey.keyPair(open(sealed), publicKey) to publicKey
    }
    val made = PhoneKey.generate()
    prefs.edit().putString("seed", seal(made.seed)).putString("pub", Base64.getEncoder().encodeToString(made.publicKey)).commit()
    return PhoneKey.keyPair(made.seed, made.publicKey) to made.publicKey
  }

  private fun seal(plain: ByteArray): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val body = cipher.doFinal(plain)
    return Base64.getEncoder().encodeToString(cipher.iv) + ":" + Base64.getEncoder().encodeToString(body)
  }

  private fun open(sealed: String): ByteArray {
    val (iv, body) = sealed.split(":", limit = 2).map { Base64.getDecoder().decode(it) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
    return cipher.doFinal(body)
  }

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
    return generator.generateKey()
  }

  private companion object { const val ALIAS = "harns-ssh-vault" }
}
