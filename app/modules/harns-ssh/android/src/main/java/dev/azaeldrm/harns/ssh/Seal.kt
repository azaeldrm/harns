package dev.azaeldrm.harns.ssh

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Seals small secrets with an AES-GCM key that lives in the Android Keystore under `alias` and never leaves it. */
class Seal(private val alias: String) {
  private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  /** Whether the Keystore holds this seal's key: a fact only this app's own process can change. */
  val exists: Boolean get() = store.containsAlias(alias)

  fun close(plain: ByteArray): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val body = cipher.doFinal(plain)
    return Base64.getEncoder().encodeToString(cipher.iv) + ":" + Base64.getEncoder().encodeToString(body)
  }

  fun open(sealed: String): ByteArray {
    val (iv, body) = sealed.split(":", limit = 2).map { Base64.getDecoder().decode(it) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
    return cipher.doFinal(body)
  }

  fun delete() = store.deleteEntry(alias)

  fun key(): SecretKey {
    (store.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
    return generator.generateKey()
  }
}
