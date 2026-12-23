import dev.azaeldrm.harns.bridge.core.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.test.*

class CallsTest {
  private fun calls(ms: Long = 5000) = Calls({ System.nanoTime() / 1_000_000 }, TIMEOUTS_MS.mapValues { ms })

  @Test fun `a call is handed to JS and returns its answer as it is`() {
    val c = calls()
    c.listen { call -> thread { c.answer(call.id, """{"ok":true,"was":"${call.method} ${call.args}"}""") } }
    assertEquals("""{"ok":true,"was":"list {}"}""", c.run("list", "{}") { fail("JS is already up") })
  }

  @Test fun `a call before JS is up starts it and is handed over when it listens`() {
    val c = calls()
    var booted = 0
    val got = c.run("ping", "{}") { booted++; thread { c.listen { call -> c.answer(call.id, "pong") } } }
    assertEquals("pong", got)
    assertEquals(1, booted)
  }

  @Test fun `a call nobody answers times out, and a late answer does nothing`() {
    val c = calls(50)
    var id = ""
    c.listen { id = it.id }
    assertContains(c.run("read", "{}") {}, "\"timeout\"")
    c.answer(id, "late")
  }

  @Test fun `a call JS never saw isn't handed over after it timed out`() {
    val c = calls(50)
    assertContains(c.run("send", "{}") {}, "nothing was done")
    c.listen { fail("the caller was already told it failed") }
  }

  @Test fun `after JS goes, calls start it again`() {
    val c = calls()
    c.listen { fail("gone") }
    c.unlisten()
    assertEquals("back", c.run("ping", "{}") { c.listen { call -> c.answer(call.id, "back") } })
  }

  @Test fun `an unknown method never reaches JS`() {
    assertContains(calls().run("format_phone", "{}") { fail() }, "\"invalid_args\"")
  }

  @Test fun `calls past the limit are refused instead of taking every Binder thread`() {
    val c = calls()
    val arrived = CountDownLatch(MAX_WAITING)
    val ids = java.util.concurrent.ConcurrentLinkedQueue<String>()
    c.listen { ids.add(it.id); arrived.countDown() }
    val held = List(MAX_WAITING) { thread { c.run("list", "{}") {} } }
    assertTrue(arrived.await(2, TimeUnit.SECONDS))
    assertContains(c.run("list", "{}") {}, "busy")
    ids.forEach { c.answer(it, "{}") }
    held.forEach { it.join() }
  }

  @Test fun `actions get longer than reads`() {
    assertEquals(setOf("send", "interrupt", "new_session", "close_session"), TIMEOUTS_MS.filterValues { it == 35_000L }.keys)
    assertEquals(setOf("ping", "list", "status", "focus", "read"), TIMEOUTS_MS.filterValues { it == 15_000L }.keys)
  }

  @Test fun `a failure is JSON whatever its message holds`() {
    assertEquals("""{"ok":false,"code":"error","error":"a \"b\" \\ c\nd\u0001é"}""", failure("error", "a \"b\" \\ c\nd\u0001é"))
  }

  @Test fun `Hoxus can't ask for the state dump, and it fails at once or soon when JS isn't there`() {
    assertContains(calls().run("dump", "{}") {}, "Unknown method")
    assertContains(Calls({ System.nanoTime() / 1_000_000 }, DUMP_TIMEOUTS_MS.mapValues { 50 }).run("dump", "{}") {}, "\"timeout\"")
    assertTrue(DUMP_TIMEOUTS_MS.values.all { it < 5_000 }) // Android calls an app that keeps its main thread that long stuck
  }
}
