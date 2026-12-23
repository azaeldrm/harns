import dev.azaeldrm.harns.phone.core.Toolset
import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ToolsetTest {
  private val root = File("/data/user/0/dev.azaeldrm.harns/files/phone")
  private val native = File("/data/app/~~x==/dev.azaeldrm.harns-y==/lib/arm64")
  private val toolset = Toolset(root, native)

  @Test fun `every hc command starts through the jail`() {
    assertEquals(listOf("$native/libjail.so", "$native/libhc.so", "server", "start"), toolset.hc("server", "start"))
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

  /** A phone's folder after the tools were unpacked, and what giving Pi does to it. */
  private class Given {
    val root: File = Files.createTempDirectory("toolset").toFile()
    val toolset = Toolset(root, root)
    val command = File(root, "home/.local/bin/pi")
    val folder = File(root, "home/.local/lib/node_modules/@earendil-works/pi-coding-agent")
    var unpacked = 0
    init { toolset.folders.forEach { it.mkdirs() } }
    fun give(text: String = "harns's", fail: Boolean = false) = toolset.givePi {
      unpacked++
      File(it, "dist/bundle").mkdirs()
      File(it, "dist/bundle/cli.js").writeText(text)
      if (fail) throw IllegalStateException("cut short")
    }
  }

  @Test fun `Pi is given where npm would have installed it, once`() {
    val p = Given()
    p.give()
    assertEquals("harns's", p.command.readText())
    assertEquals(File(p.folder, "dist/bundle/cli.js").canonicalPath, p.command.canonicalPath)
    p.command.writeText("updated by pi update")
    p.give("a newer harns's")
    assertEquals("updated by pi update", p.command.readText())
    assertEquals(1, p.unpacked)
  }

  @Test fun `a Pi the person removed doesn't come back`() {
    val p = Given()
    p.give()
    p.command.delete()
    p.folder.deleteRecursively()
    p.give()
    assertFalse(Files.isSymbolicLink(p.command.toPath()) || p.folder.exists())
  }

  @Test fun `a Pi the person installed first is left alone, whichever way`() {
    val npm = Given()
    npm.folder.mkdirs()
    File(npm.folder, "package.json").writeText("theirs")
    npm.give()
    assertEquals(listOf("package.json"), npm.folder.list()!!.toList())
    val own = Given()
    own.command.writeText("theirs")
    own.give()
    assertEquals("theirs", own.command.readText())
    assertFalse(own.folder.exists())
    assertEquals(0, npm.unpacked + own.unpacked)
  }

  @Test fun `one cut short is given again, and nothing half unpacked is left`() {
    val p = Given()
    runCatching { p.give(fail = true) }
    assertFalse(p.command.exists() || p.folder.exists())
    p.give()
    assertEquals("harns's", p.command.readText())
    assertFalse(File(p.root, "pi").exists())
    // or cut short between the link and the move
    val q = Given()
    Files.createSymbolicLink(q.command.toPath(), File("../lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js").toPath())
    q.give()
    assertEquals("harns's", q.command.readText())
  }
}
