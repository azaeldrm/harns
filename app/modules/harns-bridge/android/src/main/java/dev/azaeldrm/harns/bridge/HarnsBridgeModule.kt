package dev.azaeldrm.harns.bridge

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The bridge's JS side: hands Hoxus's calls to src/services/bridge.ts and takes its answers; Settings' allow and revoke. */
class HarnsBridgeModule : Module() {
  private val auth get() = Bridge.auth(appContext.reactContext ?: throw CodedException("no_context", "No Android context", null))
  private fun access() = mapOf("installed" to auth.installed(), "pinned" to auth.pinned())

  override fun definition() = ModuleDefinition {
    Name("HarnsBridge")
    Events("onCall", "onDump")

    Function("listen") {
      Bridge.calls.listen { c -> sendEvent("onCall", mapOf("id" to c.id, "method" to c.method, "args" to c.args, "timeoutMs" to c.leftMs.toDouble())) }
    }
    Function("respond") { id: String, json: String -> Bridge.calls.answer(id, json) }
    Function("listenForDumps") { Bridge.dumps.listen { c -> sendEvent("onDump", mapOf("id" to c.id)) } }
    Function("respondToDump") { id: String, json: String -> Bridge.dumps.answer(id, json) }
    Function("hold") {
      UiThreadUtil.runOnUiThread {
        val rc = appContext.reactContext as? ReactContext ?: return@runOnUiThread
        try { HeadlessJsTaskContext.getInstance(rc).startTask(HeadlessJsTaskConfig("HarnsBridge", Arguments.createMap(), 0, true)) } catch (_: Exception) {}
      }
    }

    Function("access") { access() }
    Function("allow") {
      if (!auth.allow()) throw CodedException("not_installed", "Hoxus isn't installed", null)
      access()
    }
    Function("revoke") { auth.revoke(); access() }

    OnDestroy { Bridge.calls.unlisten(); Bridge.dumps.unlisten() }
  }
}
