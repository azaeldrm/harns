import dev.azaeldrm.harns.ssh.core.HostKey
import dev.azaeldrm.harns.ssh.core.Link
import dev.azaeldrm.harns.ssh.core.PhoneKey
import dev.azaeldrm.harns.ssh.core.SshCore
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The S1/S2 probes (.local/research/probes) through the module: `hc connect` over a harns-ssh link to the test
 * container (hc 0.1.18 inside), with framed multiplexing. Scratch terminals are named harns-test-* and removed.
 */
class HcProbeTest {
  @AfterTest fun reset() { if (System.getenv("HARNS_TEST_SSHD") == "1") Sshd.reset() }

  private class Hc(host: HostKey, pair: java.security.KeyPair) {
    private val raw = LinkedBlockingQueue<ByteArray>()
    val link: Link = SshCore.openLink(Sshd.HOST, Sshd.PORT, Sshd.USER, host, pair, "~/.local/bin/hc connect", { raw.put(it) }, { })
    private var buf = ByteArray(0)
    private var nextId = 1
    private val replies = HashMap<Int, String>()
    val channels = HashMap<Int, ByteArrayOutputStream>()

    private fun fill(ms: Long): Boolean { val c = raw.poll(ms, TimeUnit.MILLISECONDS) ?: return false; buf += c; return true }
    fun line(): String {
      while (true) { val i = buf.indexOf('\n'.code.toByte()); if (i >= 0) { val l = String(buf, 0, i); buf = buf.copyOfRange(i + 1, buf.size); return l }; check(fill(10_000)) { "no line" } }
    }
    fun frame(ch: Int, kind: Int, payload: ByteArray) {
      val b = ByteBuffer.allocate(9 + payload.size).order(ByteOrder.LITTLE_ENDIAN)
      b.putInt(ch); b.put(kind.toByte()); b.putInt(payload.size); b.put(payload)
      link.write(b.array())
    }
    fun pump(ms: Long) {
      val until = System.currentTimeMillis() + ms
      while (System.currentTimeMillis() < until) {
        while (buf.size >= 9) {
          val h = ByteBuffer.wrap(buf, 0, 9).order(ByteOrder.LITTLE_ENDIAN)
          val ch = h.int; val kind = h.get().toInt(); val n = h.int
          if (buf.size < 9 + n) break
          val p = buf.copyOfRange(9, 9 + n); buf = buf.copyOfRange(9 + n, buf.size)
          if (ch == 0 && kind == 0) { val m = String(p); Regex("\"id\":(\\d+)").find(m)?.let { replies[it.groupValues[1].toInt()] = m } }
          else if (kind == 0) { channels.getOrPut(ch) { ByteArrayOutputStream() }.write(p); frame(ch, 1, ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(n).array()) }
        }
        fill(50)
      }
    }
    fun call(method: String, params: String): String {
      val id = ++nextId
      frame(0, 0, """{"jsonrpc":"2.0","id":$id,"method":"$method","params":$params}""".toByteArray())
      val until = System.currentTimeMillis() + 15_000
      while (System.currentTimeMillis() < until) { pump(100); replies.remove(id)?.let { return it } }
      error("no reply to $method")
    }
    fun plainCall(id: Int, method: String, params: String): String {
      link.write("""{"jsonrpc":"2.0","id":$id,"method":"$method","params":$params}""".plus("\n").toByteArray())
      return line()
    }
  }

  private fun setUp(): Pair<HostKey, java.security.KeyPair> {
    val pw = Sshd.password()
    val host = SshCore.probeHostKey(Sshd.HOST, Sshd.PORT)
    val made = PhoneKey.generate()
    val pair = PhoneKey.keyPair(made.seed, made.publicKey)
    SshCore.bootstrap(Sshd.HOST, Sshd.PORT, Sshd.USER, pw.toCharArray(), host, pair, PhoneKey.line(made.publicKey, "harns-test"))
    return host to pair
  }

  private fun address(reply: String) = Regex("\"address\":\"([^\"]+)\"").find(reply)!!.groupValues[1]

  @Test fun s1SendArrivesAsPlainTyping() {
    val (host, pair) = setUp()
    val hc = Hc(host, pair)
    assertTrue(hc.plainCall(1, "hello", """{"generation":1}""").contains("\"result\""))
    var n = 1
    val run = hc.plainCall(++n, "terminal.run", """{"argv":["bash","--norc","--noprofile"],"name":"harns-test-s1","no_parent":true}""")
    val addr = address(run)
    Thread.sleep(800)
    hc.plainCall(++n, "terminal.send", """{"terminal":"$addr","text":"echo PROBE_$((40+2))"}""")
    Thread.sleep(4500)
    val screen = hc.plainCall(++n, "terminal.read", """{"terminal":"$addr","lines":0}""")
    hc.plainCall(++n, "terminal.kill", """{"terminal":"$addr"}"""); Thread.sleep(400)
    hc.plainCall(++n, "terminal.rm", """{"terminal":"$addr"}""")
    hc.link.close()
    assertTrue(screen.contains("PROBE_42") && !screen.contains("<hc"), screen)
  }

  @Test fun s2OneLinkCarriesRpcEventsAndAttach() {
    val (host, pair) = setUp()
    val hc = Hc(host, pair)
    hc.link.write("""{"jsonrpc":"2.0","id":1,"method":"hello","params":{"generation":1,"framed":true}}""".plus("\n").toByteArray())
    assertTrue(hc.line().contains("\"framed\":true"))
    val events = Regex("\"channel\":(\\d+)").find(hc.call("events.subscribe", "{}"))!!.groupValues[1].toInt()
    val addr = address(hc.call("terminal.run", """{"argv":["bash","--norc","--noprofile"],"name":"harns-test-s2","no_parent":true}"""))
    Thread.sleep(800)
    val attach = Regex("\"channel\":(\\d+)").find(hc.call("terminal.attach", """{"terminal":"$addr","cols":80,"rows":24}"""))!!.groupValues[1].toInt()
    hc.pump(500)
    hc.frame(attach, 0, "echo MUX_$((6*7))\r".toByteArray())
    hc.pump(1500)
    val status = hc.call("server.status", "{}")
    hc.frame(attach, 2, ByteArray(0)); hc.pump(300)
    hc.call("terminal.kill", """{"terminal":"$addr"}"""); Thread.sleep(400)
    hc.call("terminal.rm", """{"terminal":"$addr"}""")
    hc.link.close()
    assertTrue(status.contains("\"result\""), "JSON-RPC answers while streams are open")
    assertTrue(hc.channels[attach]?.toString()?.contains("MUX_42") == true, "attach stream echoed MUX_42")
    assertTrue((hc.channels[events]?.size() ?: 0) > 0, "the events stream delivered")
    assertEquals(true, events != attach)
  }
}
