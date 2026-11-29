import dev.azaeldrm.harns.ssh.core.HostKey
import dev.azaeldrm.harns.ssh.core.SshCore
import dev.azaeldrm.harns.ssh.core.SshFailure
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** Against HC_TEST_HOST's real sshd (no authentication needed). */
class SshCoreLinkTest {
  @Test fun probedHostKeyMatchesSshKeyscan() {
    val host = testHost()
    val key = SshCore.probeHostKey(host, 22)
    val keyscan = sh("sh", "-c", "ssh-keyscan -t ${key.alg} $host 2>/dev/null | ssh-keygen -lf - | awk '{print \$2}'").trim()
    assertEquals(keyscan, key.sha256)
  }

  @Test fun aWrongPinFailsAsHostKeyChangedBeforeAnyAuthentication() {
    val host = testHost()
    val real = SshCore.probeHostKey(host, 22)
    val wrong = HostKey(real.alg, Base64.getEncoder().encodeToString(ByteArray(51) { 7 }))
    val e = assertFailsWith<SshFailure> { SshCore.connect(host, 22, wrong) }
    assertEquals("host_key_changed", e.code)
  }

  @Test fun anUnreachablePortIsUnreachable() {
    val e = assertFailsWith<SshFailure> { SshCore.probeHostKey("127.0.0.1", 1) }
    assertTrue(e.code == "unreachable" || e.code == "timeout", e.code)
  }
}
