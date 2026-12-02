import dev.azaeldrm.harns.ssh.core.Tail
import java.io.ByteArrayInputStream
import kotlin.test.Test
import kotlin.test.assertEquals

class TailTest {
  @Test fun keepsOnlyTheLastBytesOfALongStream() {
    val data = ByteArray(1_000_000) { (it % 251).toByte() }
    val t = Tail(4096)
    t.drain(ByteArrayInputStream(data))
    assertEquals(data.copyOfRange(data.size - 4096, data.size).toList(), t.bytes().toList())
  }

  @Test fun aShortStreamComesBackWhole() {
    val t = Tail(4096)
    t.drain(ByteArrayInputStream("permission denied\n".toByteArray()))
    assertEquals("permission denied\n", String(t.bytes()))
  }
}
