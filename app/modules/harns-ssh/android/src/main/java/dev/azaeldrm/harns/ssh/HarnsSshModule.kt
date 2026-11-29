package dev.azaeldrm.harns.ssh

import dev.azaeldrm.harns.ssh.core.HostKey
import dev.azaeldrm.harns.ssh.core.Link
import dev.azaeldrm.harns.ssh.core.PhoneKey
import dev.azaeldrm.harns.ssh.core.SshCore
import dev.azaeldrm.harns.ssh.core.SshFailure
import dev.azaeldrm.harns.ssh.core.Tailnet
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap

/** harns's SSH for JS: the phone's key, host-key probing, password-once bootstrap and exec links (bytes as Base64). */
class HarnsSshModule : Module() {
  private val links = ConcurrentHashMap<String, Link>()
  private val vault by lazy { Vault(appContext.reactContext ?: throw CodedException("no_context", "No Android context", null)) }

  private fun <T> coded(block: () -> T): T = try { block() } catch (e: SshFailure) { throw CodedException(e.code, e.message, e) }

  override fun definition() = ModuleDefinition {
    Name("HarnsSsh")
    Events("onData", "onClosed")

    Function("isTailscaleUp") { Tailnet.isUp() }

    AsyncFunction("ensureKey") { comment: String ->
      coded { mapOf("publicKey" to PhoneKey.line(vault.phoneKey().second, comment)) }
    }

    AsyncFunction("probeHostKey") { host: String, port: Int ->
      coded { SshCore.probeHostKey(host, port).let { mapOf("alg" to it.alg, "key" to it.key, "sha256" to it.sha256) } }
    }

    AsyncFunction("bootstrap") { host: String, port: Int, user: String, password: String, alg: String, key: String, comment: String ->
      coded {
        val (pair, pub) = vault.phoneKey()
        SshCore.bootstrap(host, port, user, password.toCharArray(), HostKey(alg, key), pair, PhoneKey.line(pub, comment))
      }
    }

    AsyncFunction("openLink") { id: String, host: String, port: Int, user: String, alg: String, key: String, command: String ->
      coded {
        links.remove(id)?.close()
        val (pair, _) = vault.phoneKey()
        val link = SshCore.openLink(host, port, user, HostKey(alg, key), pair, command,
          { bytes -> sendEvent("onData", mapOf("id" to id, "data" to Base64.getEncoder().encodeToString(bytes))) },
          { reason -> links.remove(id); sendEvent("onClosed", mapOf("id" to id, "reason" to reason)) })
        links[id] = link
      }
    }

    Function("write") { id: String, base64: String ->
      coded { (links[id] ?: throw SshFailure("closed", "No link $id")).write(Base64.getDecoder().decode(base64)) }
    }

    AsyncFunction("close") { id: String -> links.remove(id)?.close() }

    // Debug builds use this to prove a secret never reached disk: how many files under the app's data dir contain it.
    AsyncFunction("debugScanDataDir") { needle: String ->
      val root = appContext.reactContext?.dataDir ?: return@AsyncFunction -1
      val bytes = needle.toByteArray()
      root.walkTopDown().filter { it.isFile && it.length() < 32L * 1024 * 1024 }.count { f ->
        val data = try { f.readBytes() } catch (_: Exception) { ByteArray(0) }
        data.size >= bytes.size && (0..data.size - bytes.size).any { i -> bytes.indices.all { data[i + it] == bytes[it] } }
      }
    }

    OnDestroy { links.values.forEach { it.close() }; links.clear() }
  }
}
