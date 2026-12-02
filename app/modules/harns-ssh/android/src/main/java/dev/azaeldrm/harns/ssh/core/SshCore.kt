package dev.azaeldrm.harns.ssh.core

import com.trilead.ssh2.Connection
import com.trilead.ssh2.ServerHostKeyVerifier
import com.trilead.ssh2.Session
import com.trilead.ssh2.crypto.keys.Ed25519KeyPairGenerator
import com.trilead.ssh2.crypto.keys.Ed25519PrivateKey
import com.trilead.ssh2.crypto.keys.Ed25519PublicKey
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.KeyPair
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * harns's SSH, plain JVM (no Android) so it's tested on a workstation against real machines: host-key pinning,
 * the phone's ed25519 key, password-once bootstrap and exec links that carry `hc connect`.
 * Built on ConnectBot's sshlib; the approach follows Ovis's Android app (devswha/ovis, MIT): pin the host key's
 * algorithm and bytes, refuse before any authentication when a key is unconfirmed or changed, and bound every step.
 */

/** A failure with a stable code the app maps to words: auth_failed, unreachable, timeout, host_key_changed, hc_missing. */
class SshFailure(val code: String, message: String) : Exception(message)

/** A machine's host key as harns pins it: its algorithm and wire bytes (Base64); `sha256` as `ssh-keygen -lf` prints. */
data class HostKey(val alg: String, val key: String) {
  val sha256: String get() = HostKeys.fingerprint(Base64.getDecoder().decode(key))
}

object HostKeys {
  enum class Verdict { SAME, UNKNOWN, CHANGED }

  /** SAME only for the same algorithm and bytes; no pin is UNKNOWN; anything else (a damaged pin too) is CHANGED. */
  fun judge(expected: HostKey?, algorithm: String?, key: ByteArray?): Verdict {
    if (expected == null || expected.key.isEmpty()) return Verdict.UNKNOWN
    val bytes = try { Base64.getDecoder().decode(expected.key) } catch (_: IllegalArgumentException) { return Verdict.CHANGED }
    val same = algorithm != null && algorithm == expected.alg && key != null && MessageDigest.isEqual(bytes, key)
    return if (same) Verdict.SAME else Verdict.CHANGED
  }

  fun fingerprint(key: ByteArray): String =
    "SHA256:" + Base64.getEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(key))
}

/** The phone's ed25519 key: made once; only the 32-byte seed (sealed by the Android layer) and the public key are kept. */
object PhoneKey {
  class Made(val seed: ByteArray, val publicKey: ByteArray)

  fun generate(): Made {
    val pair = Ed25519KeyPairGenerator().generateKeyPair()
    return Made((pair.private as Ed25519PrivateKey).seed, (pair.public as Ed25519PublicKey).abyte)
  }

  fun keyPair(seed: ByteArray, publicKey: ByteArray): KeyPair = KeyPair(Ed25519PublicKey(publicKey), Ed25519PrivateKey(seed))

  /** The OpenSSH public key line for authorized_keys: `ssh-ed25519 <base64 wire> <comment>`. */
  fun line(publicKey: ByteArray, comment: String): String {
    val wire = ByteArrayOutputStream()
    DataOutputStream(wire).use { out ->
      val name = "ssh-ed25519".toByteArray()
      out.writeInt(name.size); out.write(name)
      out.writeInt(publicKey.size); out.write(publicKey)
    }
    return "ssh-ed25519 " + Base64.getEncoder().encodeToString(wire.toByteArray()) + " " + comment
  }
}

/** One exec channel running a command (`~/.local/bin/hc connect`): bytes out through `onData`, in through `write`. */
class Link internal constructor(
  private val connection: Connection,
  private val session: Session,
  private val onData: (ByteArray) -> Unit,
  private val onClosed: (String) -> Unit,
) {
  private val closed = AtomicBoolean(false)
  // declared before init: the stderr thread started there uses it
  private val stderr = Tail(STDERR_KEEP)
  /** The last few KiB the command wrote to stderr (for diagnostics). */
  fun stderrTail(): String = String(stderr.bytes(), Charsets.UTF_8)
  private val keepalive: ScheduledFuture<*> = TIMERS.scheduleAtFixedRate({
    try { connection.sendIgnorePacket() } catch (_: IOException) { finish("network") }
  }, 30, 30, TimeUnit.SECONDS)

  init {
    Thread({
      val buf = ByteArray(65536)
      try {
        val input = session.stdout
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          if (n > 0) onData(buf.copyOf(n))
        }
        finish("eof")
      } catch (_: IOException) {
        finish("network")
      }
    }, "harns-ssh-read").apply { isDaemon = true }.start()
    // stderr is drained for the life of the link (an unread stderr stalls the channel) keeping only its last bytes
    Thread({ try { stderr.drain(session.stderr) } catch (_: IOException) {} }, "harns-ssh-err").apply { isDaemon = true }.start()
  }

  @Synchronized
  fun write(bytes: ByteArray) {
    if (closed.get()) throw SshFailure("closed", "The link is closed")
    try { session.stdin.write(bytes); session.stdin.flush() } catch (e: IOException) { finish("network"); throw SshFailure("network", e.message ?: "write failed") }
  }

  fun close() = finish("closed")

  private fun finish(reason: String) {
    if (!closed.compareAndSet(false, true)) return
    keepalive.cancel(false)
    try { session.close() } catch (_: Exception) {}
    try { connection.close() } catch (_: Exception) {}
    onClosed(reason)
  }

  companion object {
    const val STDERR_KEEP = 4096
    internal val TIMERS = Executors.newScheduledThreadPool(1) { r -> Thread(r, "harns-ssh-timer").apply { isDaemon = true } }
  }
}

object SshCore {
  private const val CONNECT_MS = 10_000
  private const val KEX_MS = 15_000
  private const val STEP_MS = 30_000L

  private class Check(val expected: HostKey?) : ServerHostKeyVerifier {
    var seen: HostKey? = null
    var verdict = HostKeys.Verdict.UNKNOWN
    override fun verifyServerHostKey(hostname: String?, port: Int, algorithm: String?, key: ByteArray?): Boolean {
      if (algorithm != null && key != null) seen = HostKey(algorithm, Base64.getEncoder().encodeToString(key))
      verdict = HostKeys.judge(expected, algorithm, key)
      return verdict == HostKeys.Verdict.SAME
    }
  }

  /** The machine's host key, read during key exchange; nothing is authenticated (the connection is refused right after). */
  fun probeHostKey(host: String, port: Int = 22): HostKey {
    val check = Check(null)
    val connection = Connection(host, port)
    try {
      connection.connect(check, CONNECT_MS, KEX_MS)
    } catch (e: IOException) {
      check.seen?.let { return it }
      throw unreachable(e)
    } finally {
      connection.close()
    }
    throw SshFailure("unreachable", "The machine accepted an unconfirmed host key check")
  }

  /** A connection to a machine whose host key must equal `expect` (same algorithm, same bytes), else host_key_changed. */
  fun connect(host: String, port: Int, expect: HostKey): Connection {
    val check = Check(expect)
    val connection = Connection(host, port)
    connection.setServerHostKeyAlgorithms(arrayOf(expect.alg))
    try {
      connection.connect(check, CONNECT_MS, KEX_MS)
      return connection
    } catch (e: IOException) {
      connection.close()
      if (check.verdict == HostKeys.Verdict.CHANGED || (check.seen == null && offersOtherKinds(e))) throw SshFailure("host_key_changed", "The machine's host key changed")
      throw unreachable(e)
    }
  }

  /** Signs in with the phone's key, bounded in time. */
  fun signIn(connection: Connection, user: String, pair: KeyPair) {
    within(connection) {
      if (!connection.authenticateWithPublicKey(user, pair)) throw SshFailure("auth_failed", "The machine refused harns's key")
    }
  }

  /**
   * Password once: signs in with `password`, adds `publicKeyLine` to ~/.ssh/authorized_keys if it isn't there, checks
   * that key login now works, and keeps nothing (the password lives only in this call).
   */
  fun bootstrap(host: String, port: Int, user: String, password: CharArray, expect: HostKey, pair: KeyPair, publicKeyLine: String) {
    val connection = connect(host, port, expect)
    try {
      within(connection) {
        val ok = connection.isAuthMethodAvailable(user, "password") && connection.authenticateWithPassword(user, String(password))
        if (!ok) throw SshFailure("auth_failed", "Wrong user or password")
      }
      val b64 = Base64.getEncoder().encodeToString(publicKeyLine.toByteArray())
      val script = "umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && L=\$(printf %s '$b64' | base64 -d) && " +
        "(grep -qxF \"\$L\" ~/.ssh/authorized_keys || printf '%s\\n' \"\$L\" >> ~/.ssh/authorized_keys)"
      val code = run(connection, script)
      if (code != 0) throw SshFailure("bootstrap_failed", "Couldn't add harns's key on the machine (exit $code)")
    } finally {
      connection.close()
      password.fill('\u0000')
    }
    val check = connect(host, port, expect)
    try { signIn(check, user, pair) } finally { check.close() }
  }

  /** How long `run` lets a command take before closing its channel. */
  const val RUN_MS = 120_000L

  /**
   * Runs `command` to completion on a signed-in connection; returns its exit code. stdout and stderr drain at the same
   * time (reading one to the end first can stall the command once the other fills its window), each keeping only its
   * last bytes, and the channel is closed after `timeoutMs`.
   */
  fun run(connection: Connection, command: String, timeoutMs: Long = RUN_MS): Int {
    val session = within(connection) { connection.openSession() }
    val timedOut = java.util.concurrent.atomic.AtomicBoolean(false)
    val killer = Link.TIMERS.schedule({ timedOut.set(true); try { session.close() } catch (_: Exception) {} }, timeoutMs, TimeUnit.MILLISECONDS)
    try {
      session.execCommand(command)
      val err = Thread({ try { Tail(Link.STDERR_KEEP).drain(session.stderr) } catch (_: IOException) {} }, "harns-ssh-run-err").apply { isDaemon = true; start() }
      try { Tail(Link.STDERR_KEEP).drain(session.stdout) } catch (e: IOException) { if (!timedOut.get()) throw e }
      err.join(timeoutMs)
      if (timedOut.get()) throw SshFailure("timeout", "The command took longer than ${timeoutMs / 1000} s")
      session.waitForCondition(com.trilead.ssh2.ChannelCondition.EXIT_STATUS, STEP_MS)
      return session.exitStatus ?: -1
    } finally {
      killer.cancel(false)
      session.close()
    }
  }

  /** Signs in with the phone's key and opens an exec channel running `command`, streaming its bytes. */
  fun openLink(host: String, port: Int, user: String, expect: HostKey, pair: KeyPair, command: String,
               onData: (ByteArray) -> Unit, onClosed: (String) -> Unit): Link {
    val connection = connect(host, port, expect)
    try {
      signIn(connection, user, pair)
      val session = within(connection) { connection.openSession() }
      session.execCommand(command)
      return Link(connection, session, onData, onClosed)
    } catch (e: Exception) {
      connection.close()
      throw e
    }
  }

  /** `step`, with the connection closed if it takes longer than STEP_MS (sshlib's own waits have no limit). */
  private fun <T> within(connection: Connection, step: () -> T): T {
    val expired = AtomicBoolean(false)
    val alarm = Link.TIMERS.schedule({ expired.set(true); connection.close() }, STEP_MS, TimeUnit.MILLISECONDS)
    try {
      return step()
    } catch (e: SshFailure) {
      throw if (expired.get()) SshFailure("timeout", "The machine did not answer in time") else e
    } catch (e: IOException) {
      throw if (expired.get()) SshFailure("timeout", "The machine did not answer in time") else unreachable(e)
    } finally {
      alarm.cancel(false)
    }
  }

  private fun offersOtherKinds(e: Throwable): Boolean =
    generateSequence(e) { it.cause?.takeIf { c -> c !== it } }.any { c ->
      val m = c.message.orEmpty(); m.contains("host key") || m.contains("proposals do not match") || m.contains("Cannot negotiate")
    }

  internal fun unreachable(e: Throwable): SshFailure {
    for (c in generateSequence(e) { it.cause?.takeIf { c -> c !== it } }) {
      when (c) {
        is UnknownHostException -> return SshFailure("unreachable", "No such host: ${c.message}")
        is SocketTimeoutException -> return SshFailure("timeout", "No answer in time")
        is ConnectException -> return SshFailure("unreachable", "Nothing answers on that SSH port")
      }
    }
    // sshlib wraps the real failure ("There was a problem while connecting to host:port"): name the innermost cause too.
    val root = generateSequence(e) { it.cause?.takeIf { c -> c !== it } }.last()
    val why = root.message?.takeIf { root !== e && it.isNotBlank() }?.let { " (${root.javaClass.simpleName}: $it)" } ?: ""
    return SshFailure("unreachable", (e.message ?: "Couldn't reach the machine") + why)
  }
}

/** Reads a stream to its end, keeping only the last `keep` bytes. */
class Tail(private val keep: Int) {
  private val ring = ByteArray(keep)
  private var total = 0L

  fun drain(input: java.io.InputStream) {
    val buf = ByteArray(8192)
    while (true) {
      val n = input.read(buf)
      if (n < 0) return
      synchronized(this) { for (i in 0 until n) { ring[(total % keep).toInt()] = buf[i]; total++ } }
    }
  }

  @Synchronized fun bytes(): ByteArray {
    if (total <= keep) return ring.copyOf(total.toInt())
    val start = (total % keep).toInt()
    return ring.copyOfRange(start, keep) + ring.copyOfRange(0, start)
  }
}
