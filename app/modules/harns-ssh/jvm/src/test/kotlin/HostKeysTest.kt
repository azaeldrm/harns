import dev.azaeldrm.harns.ssh.core.HostKey
import dev.azaeldrm.harns.ssh.core.HostKeys
import dev.azaeldrm.harns.ssh.core.PhoneKey
import java.io.File
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class HostKeysTest {
  private val key = byteArrayOf(1, 2, 3, 4)
  private val pin = HostKey("ssh-ed25519", Base64.getEncoder().encodeToString(key))

  @Test fun sameAlgorithmAndBytesIsSame() = assertEquals(HostKeys.Verdict.SAME, HostKeys.judge(pin, "ssh-ed25519", key))
  @Test fun noPinIsUnknown() = assertEquals(HostKeys.Verdict.UNKNOWN, HostKeys.judge(null, "ssh-ed25519", key))
  @Test fun otherBytesAreChanged() = assertEquals(HostKeys.Verdict.CHANGED, HostKeys.judge(pin, "ssh-ed25519", byteArrayOf(9)))
  @Test fun otherAlgorithmIsChanged() = assertEquals(HostKeys.Verdict.CHANGED, HostKeys.judge(pin, "ssh-rsa", key))
  @Test fun damagedPinIsChanged() = assertEquals(HostKeys.Verdict.CHANGED, HostKeys.judge(HostKey("ssh-ed25519", "%%%"), "ssh-ed25519", key))

  @Test fun phoneKeyLineIsAnOpenSshEd25519KeyThatSshKeygenReads() {
    val made = PhoneKey.generate()
    assertEquals(32, made.seed.size); assertEquals(32, made.publicKey.size)
    val f = File.createTempFile("harns", ".pub").apply { writeText(PhoneKey.line(made.publicKey, "harns-test") + "\n"); deleteOnExit() }
    val out = sh("ssh-keygen", "-l", "-f", f.path)
    assertTrue(out.contains("ED25519") && out.contains("harns-test"), out)
  }

  @Test fun keyPairRebuildsFromSeedAndPublicKey() {
    val made = PhoneKey.generate()
    val pair = PhoneKey.keyPair(made.seed, made.publicKey)
    assertEquals("EdDSA", pair.private.algorithm.let { if (it == "Ed25519") "EdDSA" else it })
  }
}
