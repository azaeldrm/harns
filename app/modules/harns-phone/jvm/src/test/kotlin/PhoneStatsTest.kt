import dev.azaeldrm.harns.phone.core.PhoneStats
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class PhoneStatsTest {
  @Test fun `cpuModel prefers SoC maker and model, avoids duplicates, and falls back to hardware`() {
    assertEquals("Google Tensor G4", PhoneStats.cpuModel("Google", "Tensor G4", "tokay"))
    assertEquals("Google Tensor G4", PhoneStats.cpuModel("google", "Google Tensor G4", "tokay"))
    assertEquals("SM8650", PhoneStats.cpuModel("unknown", "SM8650", "qcom"))
    assertEquals("qcom", PhoneStats.cpuModel("unknown", "unknown", "qcom"))
    assertEquals("", PhoneStats.cpuModel(null, "", "unknown"))
  }

  @Test fun `parseLoadAvg reads the three load averages and rejects bad input`() {
    assertEquals(listOf(0.42, 0.38, 0.31), PhoneStats.parseLoadAvg("0.42 0.38 0.31 1/412 12345\n"))
    assertNull(PhoneStats.parseLoadAvg(null))
    assertNull(PhoneStats.parseLoadAvg(""))
    assertNull(PhoneStats.parseLoadAvg("0.42 0.38"))
    assertNull(PhoneStats.parseLoadAvg("-1.0 0.2 0.3"))
    assertNull(PhoneStats.parseLoadAvg("NaN 0.2 0.3"))
  }

  @Test fun `parseCpuTimes and cpuPercent compute busy percentage across samples`() {
    val first = PhoneStats.parseCpuTimes("cpu  100 10 40 800 50 0 0 0 0 0")
    val second = PhoneStats.parseCpuTimes("cpu  140 10 60 850 60 0 0 0 0 0")
    assertEquals(1000L to 850L, first)
    assertEquals(1120L to 910L, second)
    // dTotal = 120, dIdle = 60 -> 50%
    assertEquals(50.0, PhoneStats.cpuPercent(first, second))
    assertNull(PhoneStats.cpuPercent(null, second))
    assertNull(PhoneStats.cpuPercent(first, first))
    assertNull(PhoneStats.parseCpuTimes("cpu0 10 20 30 40 50"))
    assertNull(PhoneStats.parseCpuTimes("cpu 10 20 30"))
  }

  @Test fun `batteryLevel and batteryCharging interpret Android battery extras`() {
    assertEquals(84.0, PhoneStats.batteryLevel(84, 100))
    assertEquals(50.0, PhoneStats.batteryLevel(1, 2))
    assertNull(PhoneStats.batteryLevel(-1, 100))
    assertNull(PhoneStats.batteryLevel(50, 0))

    assertEquals(true, PhoneStats.batteryCharging(PhoneStats.BATTERY_STATUS_CHARGING, 0))
    assertEquals(true, PhoneStats.batteryCharging(PhoneStats.BATTERY_STATUS_FULL, 1))
    assertEquals(false, PhoneStats.batteryCharging(PhoneStats.BATTERY_STATUS_FULL, 0))
    assertEquals(false, PhoneStats.batteryCharging(PhoneStats.BATTERY_STATUS_DISCHARGING, 0))
    assertEquals(false, PhoneStats.batteryCharging(PhoneStats.BATTERY_STATUS_NOT_CHARGING, 1))
    assertNull(PhoneStats.batteryCharging(-1, 0))
  }

  @Test fun `jsonString extracts only top-level string fields`() {
    val pkg = """
      {
        "name": "@earendil-works/pi-coding-agent",
        "description": "Mentions \"version\": \"0.0.0\" and {braces}",
        "dependencies": { "inner": { "version": "9.9.9" }, "list": [{ "version": "8.8.8" }] },
        "version": "1.11.0"
      }
    """.trimIndent()
    assertEquals("1.11.0", PhoneStats.jsonString(pkg, "version"))
    assertEquals("@earendil-works/pi-coding-agent", PhoneStats.jsonString(pkg, "name"))
    assertNull(PhoneStats.jsonString(pkg, "missing"))
    assertNull(PhoneStats.jsonString("""{"version": 123}""", "version"))
    assertNull(PhoneStats.jsonString("""{"nested": {"version": "2.0.0"}}""", "version"))
    assertNull(PhoneStats.jsonString("""{"version": "   "}""", "version"))
  }
}
