package dev.azaeldrm.harns.phone

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/** The phone as a machine, for JS: a link to its own hc with the same events as an SSH link's (bytes as Base64). */
class HarnsPhoneModule : Module() {
  private val links = ConcurrentHashMap<String, Process>()
  private val phone by lazy { Phone(appContext.reactContext ?: throw CodedException("no_context", "No Android context", null)) }

  override fun definition() = ModuleDefinition {
    Name("HarnsPhone")
    Events("onData", "onClosed")

    Function("hasToolset") { phone.hasToolset }

    Function("status") { commands: List<String> -> phone.status(commands) }

    AsyncFunction("deviceInfo") { phone.deviceInfo() }

    AsyncFunction("openLink") { id: String -> open(id) }

    Function("write") { id: String, base64: String ->
      val process = links[id] ?: throw CodedException("closed", "No link $id", null)
      try {
        process.outputStream.run { write(Base64.getDecoder().decode(base64)); flush() }
      } catch (e: IOException) { throw CodedException("closed", e.message, e) }
    }

    AsyncFunction("close") { id: String -> links.remove(id)?.destroy() }

    OnDestroy { links.values.forEach { it.destroy() }; links.clear() }
  }

  private fun open(id: String) {
    if (!phone.hasToolset) throw CodedException("no_toolset", "This build has no tools for running agents on the phone", null)
    val process = try { phone.connect() } catch (e: Exception) { throw CodedException("phone_failed", e.message, e) }
    links.put(id, process)?.destroy()
    thread(name = "harns-phone-$id", isDaemon = true) { pump(id, process) }
  }

  /** Hands what hc says to JS until the link ends, by itself ("eof") or by close(). */
  private fun pump(id: String, process: Process) {
    val buffer = ByteArray(64 * 1024)
    try {
      while (true) {
        val n = process.inputStream.read(buffer)
        if (n < 0) break
        sendEvent("onData", mapOf("id" to id, "data" to Base64.getEncoder().encodeToString(buffer.copyOf(n))))
      }
    } catch (_: IOException) { /* close() destroyed the process while it was being read */ }
    process.destroy()
    sendEvent("onClosed", mapOf("id" to id, "reason" to if (links.remove(id, process)) "eof" else "closed"))
  }
}
