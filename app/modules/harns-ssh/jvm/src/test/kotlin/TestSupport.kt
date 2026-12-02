import java.io.File
import org.junit.jupiter.api.Assumptions.assumeTrue

/** The repo root (this project lives at app/modules/harns-ssh/jvm). */
val REPO: File = File(System.getProperty("user.dir")).resolve("../../../..").canonicalFile

/** HC_TEST_HOST (e.g. homelab-compute): a real machine whose host key the tests read. */
fun testHost(): String = System.getenv("HC_TEST_HOST").also { assumeTrue(!it.isNullOrBlank(), "HC_TEST_HOST not set") }!!

/** The dev/test-sshd container: 127.0.0.1:2222, user harnstest, password from its .env. Skips when it isn't set up. */
object Sshd {
  const val HOST = "127.0.0.1"
  const val PORT = 2222
  const val USER = "harnstest"
  fun password(): String {
    val env = REPO.resolve("dev/test-sshd/.env")
    assumeTrue(env.exists() && System.getenv("HARNS_TEST_SSHD") == "1", "test sshd not enabled (HARNS_TEST_SSHD=1)")
    return env.readLines().first { it.startsWith("HARNS_TEST_PASSWORD=") }.substringAfter("=")
  }
  fun reset() = sh(REPO.resolve("dev/test-sshd/reset.sh").path)
}

fun sh(vararg cmd: String): String {
  val p = ProcessBuilder(*cmd).redirectErrorStream(true).start()
  val out = p.inputStream.bufferedReader().readText()
  p.waitFor()
  return out
}
