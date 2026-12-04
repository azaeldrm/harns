package dev.azaeldrm.harns.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// BENCHMARK
class BenchTest {
  private val s24 = setOf("fp", "asimd", "asimddp", "fphp", "i8mm", "bf16")

  @Test fun dictationsEngineRunsEverywhere() {
    assertNull(Bench.unavailable("cpu", "arm64-v8a") { s24 })
    assertNull(Bench.unavailable("cpu", "x86_64") { emptySet() })
  }

  @Test fun theExtraEnginesAreArm64Only() {
    for (engine in listOf("i8mm", "vulkan", "opencl"))
      assertEquals("built for arm64 phones only (this is x86_64)", Bench.unavailable(engine, "x86_64") { emptySet() })
    assertNull(Bench.unavailable("vulkan", "arm64-v8a") { emptySet() })
  }

  @Test fun i8mmNeedsTheCpuFeature() {
    assertNull(Bench.unavailable("i8mm", "arm64-v8a") { s24 })
    assertEquals("this CPU has no i8mm", Bench.unavailable("i8mm", "arm64-v8a") { s24 - "i8mm" })
  }

  @Test fun theQ8ModelIsPinnedLikeTheMainOne() {
    val q8 = ModelPin.bench.getValue("q8_0")
    assertTrue(q8.url.startsWith("https://huggingface.co/handy-computer/whisper-large-v3-turbo-gguf/resolve/18ada752005f5fddef499256f9a458d0b37a203a/"))
    assertTrue(q8.url.endsWith("/whisper-large-v3-turbo-Q8_0.gguf"))
    assertEquals(886_381_728L, q8.size)
    assertEquals(64, q8.sha256.length)
    assertTrue(ModelPin.allowed(java.net.URL(q8.url)))
    // its own file names, so it never collides with the main model's
    assertTrue(q8.fileName != ModelPin.turbo.fileName && q8.partName != ModelPin.turbo.partName)
  }
}
