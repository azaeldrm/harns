import dev.azaeldrm.harns.terminal.zoom.Zoom
import dev.azaeldrm.harns.terminal.zoom.pinchStep
import kotlin.test.Test
import kotlin.test.assertEquals

class PinchZoomTest {
  private val sizes = 8..24

  @Test fun aPinchBelowTheThresholdsKeepsAccumulating() {
    assertEquals(Zoom(11, 1.08f), pinchStep(11, 1.08f, sizes))
    assertEquals(Zoom(11, 0.92f), pinchStep(11, 0.92f, sizes))
  }

  @Test fun pastAThresholdTheSizeStepsByOneAndTheScaleStartsOver() {
    assertEquals(Zoom(12, 1f), pinchStep(11, 1.12f, sizes))
    assertEquals(Zoom(10, 1f), pinchStep(11, 0.88f, sizes))
    assertEquals(Zoom(12, 1f), pinchStep(11, 2.5f, sizes), "one step however far one event jumped")
  }

  @Test fun theSizeStaysInItsRange() {
    assertEquals(Zoom(24, 1f), pinchStep(24, 1.2f, sizes))
    assertEquals(Zoom(8, 1f), pinchStep(8, 0.8f, sizes))
  }
}
