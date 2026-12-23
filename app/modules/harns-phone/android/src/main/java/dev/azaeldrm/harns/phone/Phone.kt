package dev.azaeldrm.harns.phone

import android.content.Context
import android.system.Os
import dev.azaeldrm.harns.phone.core.Toolset
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.concurrent.TimeUnit

class PhoneFailure(message: String) : Exception(message)

/** The phone's own hc and tools: unpacked and linked once per app start, then hc started and connected to. */
class Phone(private val context: Context) {
  private val native = File(context.applicationInfo.nativeLibraryDir)
  private val root = File(context.filesDir, "phone")
  private val toolset = Toolset(root, native)
  private var prepared = false

  val hasToolset: Boolean by lazy { File(native, "libhc.so").exists() }

  /**
   * Closes this process's memory to other programs of the same user, which the phone's agents are: harns opens its SSH
   * key in it. An hc from before a restart may be running already, so this comes first of all.
   */
  fun guardMemory() { if (hasToolset) Os.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) }

  /** `hc connect`, its bytes on the process's stdin and stdout. Starts hc first when it isn't running. */
  @Synchronized
  fun connect(): Process {
    if (!prepared) prepare()
    // An explicit start keeps this environment for everything hc runs; one started by `connect` would make up its own.
    val start = process("server", "start").redirectErrorStream(true).start()
    start.outputStream.close()
    val said = start.inputStream.bufferedReader().readText()
    if (!start.waitFor(START_SECONDS, TimeUnit.SECONDS) || start.exitValue() != 0) {
      start.destroy()
      throw PhoneFailure("hc didn't start: ${said.lines().lastOrNull { it.isNotBlank() } ?: "no reason given"}")
    }
    return process("connect").redirectError(File("/dev/null")).start()
  }

  private fun process(vararg args: String) = ProcessBuilder(toolset.hc(*args)).directory(toolset.home).apply {
    val system = environment().toMap()
    environment().clear()
    environment().putAll(toolset.environment(system))
  }

  private fun prepare() {
    toolset.folders.forEach { it.mkdirs() }
    unpack()
    for ((link, target) in toolset.links(asset("links.txt"))) {
      link.parentFile?.mkdirs()
      Files.deleteIfExists(link.toPath())
      Os.symlink(target.path, link.path)
    }
    prepared = true
  }

  /** Replaces the tools' files when this build brings others; the home folder stays. */
  private fun unpack() {
    val version = File(root, "version")
    if (version.exists() && version.readText() == asset("version")) return
    version.delete()
    for (folder in listOf("usr", "pi")) File(root, folder).deleteRecursively()
    val archive = File(context.cacheDir, "phone-files.tar")
    context.assets.open("phone/files.tar").use { Files.copy(it, archive.toPath(), REPLACE_EXISTING) }
    val code = ProcessBuilder("/system/bin/tar", "xf", archive.path, "-C", root.path).redirectErrorStream(true).start().run {
      inputStream.readBytes()
      waitFor()
    }
    archive.delete()
    if (code != 0) throw PhoneFailure("couldn't unpack the phone's tools (tar $code)")
    version.writeText(asset("version"))
  }

  private fun asset(name: String) = context.assets.open("phone/$name").use { it.readBytes().decodeToString() }

  private companion object {
    const val PR_SET_DUMPABLE = 4
    const val START_SECONDS = 20L
  }
}
