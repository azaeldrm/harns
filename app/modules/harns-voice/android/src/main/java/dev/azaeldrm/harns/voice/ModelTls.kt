package dev.azaeldrm.harns.voice

import java.net.Socket
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager
import javax.net.ssl.X509TrustManager

/**
 * Scoped TLS trust for model downloads only (never app-wide network_security_config): accepts the platform's system
 * CAs plus any user-installed CAs in Android's `AndroidCAStore` (aliases prefixed `user:`).
 */
internal object ModelTls {
  /** Loads user-installed CA certificates from `AndroidCAStore`, or empty on JVMs without that KeyStore. */
  fun userCaCertificates(): List<X509Certificate> = runCatching {
    val store = KeyStore.getInstance("AndroidCAStore").apply { load(null) }
    val certs = mutableListOf<X509Certificate>()
    val aliases = store.aliases()
    while (aliases.hasMoreElements()) {
      val alias = aliases.nextElement()
      if (alias.startsWith("user:")) {
        (store.getCertificate(alias) as? X509Certificate)?.let(certs::add)
      }
    }
    certs
  }.getOrDefault(emptyList())

  /** Builds a TrustManager that tries [system] first and, if rejected, validates against [system] + [userRoots]. */
  fun trustManager(system: X509TrustManager, userRoots: List<X509Certificate>): X509TrustManager {
    if (userRoots.isEmpty()) return system
    val combinedStore = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
      load(null, null)
      system.acceptedIssuers.forEachIndexed { i, cert -> setCertificateEntry("sys-$i", cert) }
      userRoots.forEachIndexed { i, cert -> setCertificateEntry("user-$i", cert) }
    }
    return combine(system, trustManagerFor(combinedStore), userRoots)
  }

  internal fun combine(
    system: X509TrustManager,
    fallback: X509TrustManager,
    extraIssuers: List<X509Certificate>,
  ): X509ExtendedTrustManager {
    val issuers = (system.acceptedIssuers.toList() + extraIssuers).toTypedArray()
    return object : X509ExtendedTrustManager() {
      override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) =
        system.checkClientTrusted(chain, authType)

      override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) {
        if (system is X509ExtendedTrustManager) system.checkClientTrusted(chain, authType, socket)
        else system.checkClientTrusted(chain, authType)
      }

      override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) {
        if (system is X509ExtendedTrustManager) system.checkClientTrusted(chain, authType, engine)
        else system.checkClientTrusted(chain, authType)
      }

      override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        try {
          system.checkServerTrusted(chain, authType)
        } catch (primary: CertificateException) {
          try {
            fallback.checkServerTrusted(chain, authType)
          } catch (_: CertificateException) {
            throw primary
          }
        }
      }

      override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) {
        try {
          if (system is X509ExtendedTrustManager) system.checkServerTrusted(chain, authType, socket)
          else system.checkServerTrusted(chain, authType)
        } catch (primary: CertificateException) {
          try {
            if (fallback is X509ExtendedTrustManager) fallback.checkServerTrusted(chain, authType, socket)
            else fallback.checkServerTrusted(chain, authType)
          } catch (_: CertificateException) {
            throw primary
          }
        }
      }

      override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) {
        try {
          if (system is X509ExtendedTrustManager) system.checkServerTrusted(chain, authType, engine)
          else system.checkServerTrusted(chain, authType)
        } catch (primary: CertificateException) {
          try {
            if (fallback is X509ExtendedTrustManager) fallback.checkServerTrusted(chain, authType, engine)
            else fallback.checkServerTrusted(chain, authType)
          } catch (_: CertificateException) {
            throw primary
          }
        }
      }

      override fun getAcceptedIssuers(): Array<X509Certificate> = issuers
    }
  }

  /**
   * Returns an [SSLSocketFactory] for model downloads that trusts system CAs plus Android user-installed CAs,
   * or null when no user CAs are installed (so the caller keeps Android's default socket factory).
   */
  fun socketFactory(userRoots: List<X509Certificate> = userCaCertificates()): SSLSocketFactory? {
    if (userRoots.isEmpty()) return null
    val system = trustManagerFor(null)
    val tm = trustManager(system, userRoots)
    return SSLContext.getInstance("TLS").apply { init(null, arrayOf(tm), null) }.socketFactory
  }

  internal fun trustManagerFor(keyStore: KeyStore?): X509TrustManager {
    val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
    factory.init(keyStore)
    return factory.trustManagers.filterIsInstance<X509TrustManager>().first()
  }
}
