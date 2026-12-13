package dev.azaeldrm.harns.voice

import java.io.File
import java.net.URLClassLoader
import org.junit.Assert.assertNotNull
import org.junit.Test

/** The module configures CohereNpu's host before anything touches ModelPin; each order must initialize cleanly. Each
 * case loads the classes fresh, since the test JVM has usually initialized them already. */
class InitOrderTest {
  private fun freshLoader() = URLClassLoader(
    System.getProperty("java.class.path").split(File.pathSeparator).map { File(it).toURI().toURL() }.toTypedArray(),
    ClassLoader.getPlatformClassLoader(),
  )

  private fun cohere2bNpu(loader: ClassLoader): Any? {
    val companion = Class.forName("dev.azaeldrm.harns.voice.ModelPin", true, loader).getDeclaredField("Companion").get(null)
    return companion.javaClass.getMethod("getCohere2bNpu").invoke(companion)
  }

  @Test fun cohereNpuFirstThenModelPin() {
    val loader = freshLoader()
    val npu = Class.forName("dev.azaeldrm.harns.voice.CohereNpu", true, loader)
    npu.getMethod("configureHost", String::class.java).invoke(npu.getField("INSTANCE").get(null), null)
    assertNotNull(cohere2bNpu(loader))
  }

  @Test fun modelPinFirst() {
    assertNotNull(cohere2bNpu(freshLoader()))
  }
}
