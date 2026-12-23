package dev.azaeldrm.harns.bridge.core

import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** The bridge's methods and how long each may take, from the call's arrival and including a cold start. */
val TIMEOUTS_MS = mapOf(
  "ping" to 15_000L, "list" to 15_000L, "status" to 15_000L, "focus" to 15_000L, "read" to 15_000L,
  "send" to 35_000L, "interrupt" to 35_000L, "new_session" to 35_000L, "close_session" to 35_000L,
)

/** The one call of the state dump. Short: Android waits for it on the main thread. */
val DUMP_TIMEOUTS_MS = mapOf("dump" to 2_000L)

/** Calls waiting at once; each holds one of the process's few Binder threads. */
const val MAX_WAITING = 8

class Call(val id: String, val method: String, val args: String, private val until: Long, private val now: () -> Long) {
  val leftMs get() = (until - now()).coerceAtLeast(0)
  internal val answer = CompletableFuture<String>()
}

/**
 * The calls between Binder threads and JS: each waits here, for a bounded time, for the envelope JS answers with. Calls
 * that arrive before JS listens are kept and handed over, in order, when it does.
 */
class Calls(private val now: () -> Long, private val timeouts: Map<String, Long> = TIMEOUTS_MS) {
  private val waiting = LinkedHashMap<String, Call>()
  private val early = ArrayDeque<Call>()
  private var listener: ((Call) -> Unit)? = null

  /** Runs one call and returns its envelope; `boot` starts JS when nothing listens yet. Blocks the calling thread. */
  fun run(method: String, args: String, boot: () -> Unit): String {
    val ms = timeouts[method] ?: return failure("invalid_args", "Unknown method: $method")
    val call = Call(UUID.randomUUID().toString(), method, args, now() + ms, now)
    val to = synchronized(this) {
      if (waiting.size >= MAX_WAITING) return failure("error", "harns is busy with other calls")
      waiting[call.id] = call
      if (listener == null) early.add(call)
      listener
    }
    try {
      if (to != null) to(call) else boot()
      return call.answer.get(ms, TimeUnit.MILLISECONDS)
    } catch (_: TimeoutException) {
      val unseen = synchronized(this) { call in early }
      return failure("timeout", if (unseen) "harns didn't start in time: nothing was done" else "harns didn't answer in time")
    } catch (e: Exception) {
      return failure("error", e.message ?: e.javaClass.simpleName)
    } finally {
      synchronized(this) { waiting.remove(call.id); early.remove(call) }
    }
  }

  /** JS is up: `l` gets the calls that waited for it, then each new one. */
  fun listen(l: (Call) -> Unit) {
    val ready = synchronized(this) { listener = l; early.toList().also { early.clear() } }
    ready.forEach(l)
  }

  /** JS is gone (a reload): calls wait for the next one. */
  fun unlisten() = synchronized(this) { listener = null }

  fun answer(id: String, json: String) { synchronized(this) { waiting[id] }?.answer?.complete(json) }
}
