import dev.azaeldrm.harns.ssh.core.WatchState
import dev.azaeldrm.harns.ssh.core.watchingTitle
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class WatchStateTest {
  private val h = 3_600_000L

  @Test fun startsOnceAndTheCapCountsFromTheFirstStart() {
    val w = WatchState()
    assertTrue(w.start(0, 2, 4 * h))
    assertFalse(w.start(3 * h, 3, 4 * h), "a second start only updates")
    assertEquals(3, w.machines)
    assertFalse(w.expired(4 * h - 1))
    assertTrue(w.expired(4 * h), "4 hours from the first start, not the second")
  }

  @Test fun stoppingReportsWhetherItWasRunning() {
    val w = WatchState()
    assertFalse(w.stop())
    w.start(0, 1, h)
    assertTrue(w.stop())
    assertFalse(w.running)
    assertFalse(w.expired(10 * h), "a stopped watch never expires")
    assertEquals(0L, w.remainingMs(0))
  }

  @Test fun remainingTimeShrinksToZero() {
    val w = WatchState()
    w.start(1000, 1, h)
    assertEquals(h - 500, w.remainingMs(1500))
    assertEquals(0L, w.remainingMs(1000 + 2 * h))
  }

  @Test fun updatesOnlyWhileRunning() {
    val w = WatchState()
    w.update(5)
    assertEquals(0, w.machines)
    w.start(0, 1, h); w.update(5)
    assertEquals(5, w.machines)
  }

  @Test fun theTitleCountsMachines() {
    assertEquals("harns · watching 1 machine", watchingTitle(1))
    assertEquals("harns · watching 3 machines", watchingTitle(3))
  }
}
