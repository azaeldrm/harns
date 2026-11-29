import dev.azaeldrm.harns.ssh.core.PhoneKey
import dev.azaeldrm.harns.ssh.core.SshCore
import dev.azaeldrm.harns.ssh.core.SshFailure
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** Password once, against the throwaway dev/test-sshd container (reset after each test). */
class BootstrapTest {
  @AfterTest fun reset() { if (System.getenv("HARNS_TEST_SSHD") == "1") Sshd.reset() }

  private fun countKeyLines(line: String): Int {
    val pw = Sshd.password()
    val out = sh(REPO.resolve("dev/test-sshd/ssh-password.sh").path, "grep -cxF '${line}' ~/.ssh/authorized_keys || true").trim()
    require(pw.isNotEmpty())
    return out.lines().last().toIntOrNull() ?: -1
  }

  @Test fun passwordOnceAddsExactlyOneLineAndKeyLoginWorksAfter() {
    val pw = Sshd.password()
    Sshd.reset()
    val host = SshCore.probeHostKey(Sshd.HOST, Sshd.PORT)
    val made = PhoneKey.generate()
    val pair = PhoneKey.keyPair(made.seed, made.publicKey)
    val line = PhoneKey.line(made.publicKey, "harns-test")
    SshCore.bootstrap(Sshd.HOST, Sshd.PORT, Sshd.USER, pw.toCharArray(), host, pair, line)
    assertEquals(1, countKeyLines(line))
    SshCore.bootstrap(Sshd.HOST, Sshd.PORT, Sshd.USER, pw.toCharArray(), host, pair, line) // again: nothing added
    assertEquals(1, countKeyLines(line))
    // key login, no password: a link streams its output, then ends
    val out = ByteArrayOutputStream()
    val done = CountDownLatch(1)
    var reason = ""
    SshCore.openLink(Sshd.HOST, Sshd.PORT, Sshd.USER, host, pair, "echo hi", { synchronized(out) { out.write(it) } }, { reason = it; done.countDown() })
    assertTrue(done.await(15, TimeUnit.SECONDS))
    assertEquals("hi\n", synchronized(out) { out.toString() })
    assertEquals("eof", reason)
  }

  @Test fun aWrongPasswordIsAuthFailed() {
    Sshd.password()
    val host = SshCore.probeHostKey(Sshd.HOST, Sshd.PORT)
    val made = PhoneKey.generate()
    val e = assertFailsWith<SshFailure> {
      SshCore.bootstrap(Sshd.HOST, Sshd.PORT, Sshd.USER, "not-the-password".toCharArray(), host, PhoneKey.keyPair(made.seed, made.publicKey), PhoneKey.line(made.publicKey, "x"))
    }
    assertEquals("auth_failed", e.code)
  }

  @Test fun thePasswordArrayIsWipedAfterUse() {
    val pw = Sshd.password().toCharArray()
    val host = SshCore.probeHostKey(Sshd.HOST, Sshd.PORT)
    val made = PhoneKey.generate()
    SshCore.bootstrap(Sshd.HOST, Sshd.PORT, Sshd.USER, pw, host, PhoneKey.keyPair(made.seed, made.publicKey), PhoneKey.line(made.publicKey, "harns-test"))
    assertTrue(pw.all { it == '\u0000' })
  }
}
