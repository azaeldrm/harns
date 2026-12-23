import dev.azaeldrm.harns.phone.core.Toolset
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ToolsetTest {
  private val root = File("/data/user/0/dev.azaeldrm.harns/files/phone")
  private val native = File("/data/app/~~x==/dev.azaeldrm.harns-y==/lib/arm64")
  private val toolset = Toolset(root, native)

  @Test fun `everything on the phone starts through the jail`() {
    assertEquals(listOf("$native/libjail.so", "$native/libhc.so", "server", "start"), toolset.hc("server", "start"))
    assertEquals("$native/libjail.so", toolset.tar().first())
  }

  @Test fun `Pi is installed from the same jail, by the phone's own Node`() {
    assertEquals(listOf("$native/libjail.so", "$root/usr/bin/node", "$root/usr/share/harns-pi/give.mjs", "$root/pi-given"), toolset.givePi())
  }

  @Test fun `links lead from the tools' folder to the library folder`() {
    assertEquals(listOf(File(root, "usr/bin/node") to File(native, "libnode.so"), File(root, "usr/bin/sh") to File(native, "libbash.so")),
      toolset.links("usr/bin/node libnode.so\nusr/bin/sh libbash.so\n"))
  }

  @Test fun `programs get their own home and none of the app's environment`() {
    val env = toolset.environment(mapOf("ANDROID_ROOT" to "/system", "ANDROID_SOCKET_zygote" to "12", "PATH" to "/app"))
    assertEquals("$root/home", env["HOME"])
    assertEquals("$root/home/.local/bin:$root/usr/bin:/system/bin", env["PATH"])
    assertEquals("$root/home/.local", env["npm_config_prefix"]) // or npm would install into PREFIX, which an update replaces
    assertEquals("/system", env["ANDROID_ROOT"])
    assertFalse("ANDROID_SOCKET_zygote" in env)
  }

  @Test fun `only programs in the home folder start through the system's linker`() {
    val env = toolset.environment(emptyMap())
    assertEquals(env["HOME"], env["TERMUX_APP__DATA_DIR"])
    assertTrue(File(env["TMPDIR"]!!).startsWith(toolset.home))
    assertFalse(File(env["PREFIX"]!!).startsWith(toolset.home))
  }

  @Test fun `hc's longest socket path fits`() {
    val holder = File(toolset.environment(emptyMap())["XDG_RUNTIME_DIR"], "herdr-core/default.holder.8cf3c2c4.sock")
    assertTrue(holder.path.length <= 107, "${holder.path.length}")
  }

  @Test fun `status says what's unpacked and which commands are there`() {
    val at = java.nio.file.Files.createTempDirectory("harns-phone").toFile()
    try {
      val tools = Toolset(at, at)
      assertEquals(mapOf("unpacked" to false, "commands" to emptyList<String>()), tools.status(listOf("pi", "codex")))
      for (file in listOf("version", "usr/bin/pi", "home/.local/bin/codex")) File(at, file).apply { parentFile.mkdirs(); writeText("") }
      assertEquals(mapOf("unpacked" to true, "commands" to listOf("pi", "codex")), tools.status(listOf("claude", "pi", "codex")))
    } finally { at.deleteRecursively() }
  }

  @Test fun `toolsVersion and piVersion read what harns unpacked on disk`() {
    val at = java.nio.file.Files.createTempDirectory("harns-phone").toFile()
    try {
      val tools = Toolset(at, at)
      assertEquals(null, tools.toolsVersion())
      assertEquals(null, tools.piVersion())
      File(at, "version").writeText("a1b2c3d4e5f60718\n")
      File(at, "home/.local/lib/node_modules/@earendil-works/pi-coding-agent/package.json").apply {
        parentFile.mkdirs()
        writeText("""{"name":"@earendil-works/pi-coding-agent","version":"1.11.0"}""")
      }
      assertEquals("a1b2c3d4e5f60718", tools.toolsVersion())
      assertEquals("1.11.0", tools.piVersion())
    } finally { at.deleteRecursively() }
  }
}
