package dev.azaeldrm.harns.ssh.core

/**
 * The native watcher's own bookkeeping. The policy proper (start when agents are busy in the background, stop after
 * 5 minutes idle) runs in JS (core/model/watcher.js); this side only enforces the hard cap and the notification's Stop,
 * so a stuck JS thread can never keep the phone awake past it.
 */
class WatchState {
  var running = false
    private set
  var machines = 0
    private set
  private var deadline = 0L

  /** Starts (true) or updates a running watch (false); the cap counts from the first start. */
  fun start(now: Long, machines: Int, maxMs: Long): Boolean {
    this.machines = machines
    if (running) return false
    running = true
    deadline = now + maxMs
    return true
  }

  fun update(machines: Int) { if (running) this.machines = machines }
  fun expired(now: Long) = running && now >= deadline
  fun remainingMs(now: Long) = if (running) maxOf(0L, deadline - now) else 0L

  /** Stops; true when it was running. */
  fun stop(): Boolean {
    val was = running
    running = false
    machines = 0
    return was
  }
}

/** The persistent notification's title while watching. */
fun watchingTitle(machines: Int) = "harns · watching $machines machine" + if (machines == 1) "" else "s"
