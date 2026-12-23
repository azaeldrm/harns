package dev.azaeldrm.harns.phone

import android.content.Context
import android.system.Os
import android.util.Log
import dev.azaeldrm.harns.phone.core.Toolset
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.util.concurrent.TimeUnit

class PhoneFailure(message: String) : Exception(message)

/** The phone's own hc and tools: unpacked and linked once per app start, then hc started and connected to. */
class Phone(private val context: Context) {
  private val native = File(context.applicationInfo.nativeLibraryDir)
  private val root = File(context.filesDir, "phone")
  private val toolset = Toolset(root, native)
  private var prepared = false

  val hasToolset: Boolean by lazy { File(native, "libhc.so").exists() }
  fun status(commands: List<String>) = toolset.status(commands)

  /**
   * Closes this process's memory to other programs of the same user, which the phone's agents are: harns opens its SSH
   * key in it. An hc from before a restart may be running already, so this runs as the app starts (HarnsPhonePackage).
   */
  fun guardMemory() { if (hasToolset) Os.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) }

  /** `hc connect`, its bytes on the process's stdin and stdout. Starts hc first when it isn't running. */
  @Synchronized
  fun connect(): Process {
    if (!prepared) prepare()
    // An explicit start keeps this environment for everything hc runs; one started by `connect` would make up its own.
    // What it says goes to a file: reading it from the process would wait for as long as anything it started keeps it open.
    val said = File(root, "hc-start.log")
    val start = process(toolset.hc("server", "start")).redirectErrorStream(true).redirectOutput(said).start()
    start.outputStream.close()
    if (!start.waitFor(START_SECONDS, TimeUnit.SECONDS)) {
      start.destroyForcibly()
      throw PhoneFailure("hc didn't start in $START_SECONDS seconds")
    }
    if (start.exitValue() != 0) throw PhoneFailure("hc didn't start: ${said.readLines().lastOrNull { it.isNotBlank() } ?: "no reason given"}")
    return process(toolset.hc("connect")).redirectError(File("/dev/null")).start()
  }

  private fun process(command: List<String>) = ProcessBuilder(command).directory(toolset.home).apply {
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
    if (!toolset.piGiven.exists() || toolset.piGiven.readText() != "done") givePi()
    prepared = true
  }

  /** Replaces the tools' files when this build brings others; the home folder stays. */
  private fun unpack() {
    val version = File(root, "version")
    if (version.exists() && version.readText() == asset("version")) return
    version.delete()
    File(root, "usr").deleteRecursively()
    // straight from the APK: a copy on disk could be swapped by an agent still running before it's unpacked
    val nowhere = File("/dev/null")
    val tar = ProcessBuilder(toolset.tar()).redirectOutput(nowhere).redirectError(nowhere).start()
    val cut = try {
      context.assets.open("phone/files.tar").use { files -> tar.outputStream.use { files.copyTo(it, 64 * 1024) } }
      null
    } catch (e: IOException) { e } // tar ended early: its exit code says so too
    val code = tar.waitFor()
    if (code != 0 || cut != null) throw PhoneFailure("couldn't unpack the phone's tools (tar $code)")
    version.writeText(asset("version"))
  }

  /** The rest works without Pi, so a failure only goes to the log; the next start of harns tries again. */
  private fun givePi() {
    val said = File(root, "pi-given.log")
    val giving = process(toolset.givePi()).redirectErrorStream(true).redirectOutput(said).start()
    giving.outputStream.close()
    if (giving.waitFor(PI_SECONDS, TimeUnit.SECONDS) && giving.exitValue() == 0) { said.delete(); return }
    giving.destroyForcibly()
    Log.w("HarnsPhone", "Pi wasn't installed: ${said.readText().takeLast(500)}")
  }

  private fun asset(name: String) = context.assets.open("phone/$name").use { it.readBytes().decodeToString() }

  private companion object {
    const val PR_SET_DUMPABLE = 4
    const val START_SECONDS = 20L
    const val PI_SECONDS = 90L
  }
}
