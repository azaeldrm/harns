package dev.azaeldrm.harns.voice

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import java.io.File
import java.util.concurrent.Executors

/*
 * BENCHMARK: the voice benchmark's functions on the HarnsVoice module (Settings › Voice input › Voice benchmark), kept
 * apart from dictation's so they go in one piece. The screen (src/services/voice-bench.ts) decides the configurations
 * and runs them one at a time through benchmarkRun; the extra models download only when the owner asks, into the
 * same private no-backup files as the main model, pinned like it (ModelPin.bench).
 */
internal class Benchmark(private val context: () -> Context, private val mainModel: () -> File?, private val emit: (List<Map<String, Any?>>) -> Unit) {
  private val stores = ModelPin.bench.mapValues { (_, pin) -> ModelStore(pin) }
  private val runner = Executors.newSingleThreadExecutor { Thread(it, "harns voice benchmark") }
  @Volatile private var stopped = false

  init {
    stores.values.forEach { store -> store.onChange = { runCatching { emit(models()) } } }
  }

  /** Each extra model: id, file name, size, bytes on the phone and status (as the main model's). */
  fun models(): List<Map<String, Any?>> = stores.map { (id, store) ->
    val ctx = context()
    store.refresh(ctx)
    val pin = ModelPin.bench.getValue(id)
    val bytes = store.bytes(ctx)
    val status = when (val state = store.state) {
      ModelStore.State.Ready -> "ready"
      is ModelStore.State.Loading -> "downloading"
      ModelStore.State.WaitingForWifi -> "waiting"
      is ModelStore.State.Failed -> "failed"
      ModelStore.State.Absent -> if (bytes > 0) "paused" else "absent"
    }
    mapOf("id" to id, "file" to pin.url.substringAfterLast('/'), "size" to pin.size, "bytes" to bytes, "status" to status,
      "percent" to if (status == "ready") 100 else pin.percent(bytes))
  }

  fun download(mobileData: Boolean) = stores.values.forEach { it.download(context(), mobileData) }

  fun delete() = stores.values.forEach { it.delete(context()) }

  private fun model(id: String): File? = when (id) {
    "q5_k_m" -> mainModel()
    else -> stores[id]?.verified(context())
  }

  /** Runs one configuration ({id, engine, model, threads, gpu}) and resolves with its outcome; never rejects for a
   * configuration that can't run (ok: false and the reason instead). */
  fun run(spec: Map<String, Any?>, warmups: Int, runs: Int, promise: Promise) {
    stopped = false
    runner.execute {
      val outcome = try {
        val s = BenchSpec(spec["id"] as? String ?: "?", spec["engine"] as? String ?: "cpu", spec["model"] as? String ?: "q5_k_m",
          (spec["threads"] as? Number)?.toInt() ?: 6, spec["gpu"] == true)
        val ctx = context()
        // dictation's session goes first, so two copies of the model don't share the phone's memory
        Engine.cancel(); Engine.unload().get()
        val file = model(s.model)
        if (file == null) BenchOutcome.Unavailable("model ${s.model} isn't downloaded")
        else Bench.run(ctx, s, file, Bench.clip(ctx), warmups, runs) { stopped }
      } catch (e: Throwable) {
        BenchOutcome.Unavailable("failed: ${why(e)}")
      }
      promise.resolve(describe(outcome))
    }
  }

  fun stop() { stopped = true; Bench.stop() }

  private fun describe(o: BenchOutcome): Map<String, Any?> = when (o) {
    is BenchOutcome.Unavailable -> mapOf("ok" to false, "reason" to o.reason)
    is BenchOutcome.Done -> mapOf("ok" to true, "loadMs" to o.loadMs, "runsMs" to o.runsMs, "encodeMs" to o.encodeMs.map { it.toDouble() },
      "decodeMs" to o.decodeMs.map { it.toDouble() }, "text" to o.text, "device" to o.device, "splits" to o.splits, "status" to o.status,
      "audioMs" to Bench.clipMs)
  }
}

internal fun ModuleDefinitionBuilder.benchmarkFunctions(bench: () -> Benchmark, context: () -> Context) {
  Function("benchmarkModels") { bench().models() }
  Function("downloadBenchmarkModels") { mobileData: Boolean? -> bench().download(mobileData == true); Unit }
  AsyncFunction("deleteBenchmarkModels") { bench().delete() }
  /** The configurations that were running when the app last closed mid-run (likely crashed it). */
  Function("benchmarkCrashed") { Bench.crashed(context()).toList() }
  Function("benchmarkForgetCrashes") { Bench.forgetCrashes(context()); Unit }
  AsyncFunction("benchmarkRun") { spec: Map<String, Any?>, warmups: Int, runs: Int, promise: Promise ->
    if (warmups < 0 || runs < 1) throw CodedException("failed", "runs must be at least 1", null)
    bench().run(spec, warmups, runs, promise)
  }
  Function("benchmarkStop") { bench().stop(); Unit }
}
