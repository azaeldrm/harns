import dev.azaeldrm.harns.ssh.core.SshCore
import java.io.IOException
import java.net.ConnectException
import kotlin.test.Test
import kotlin.test.assertEquals

class UnreachableTest {
  @Test fun aWrappedFailureNamesItsInnermostCause() {
    val e = IOException("There was a problem while connecting to 10.0.2.2:2222", IOException("Connection reset by peer"))
    val f = SshCore.unreachable(e)
    assertEquals("unreachable", f.code)
    assertEquals("There was a problem while connecting to 10.0.2.2:2222 (IOException: Connection reset by peer)", f.message)
  }

  @Test fun aRefusedPortSaysSoPlainly() {
    assertEquals("Nothing answers on that SSH port", SshCore.unreachable(IOException("x", ConnectException("refused"))).message)
  }
}
