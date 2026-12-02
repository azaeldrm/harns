/**
 * When harns keeps watching in the background (SPEC §5.6): a pure step over what's happening, so the timeline can be
 * tested without clocks. State: `{ running, startedAt, idleSince, stoppedByUser }`; each step takes `now` (ms), whether
 * the app is in the foreground, how many agents are busy (working or blocked) and whether the person tapped Stop.
 *
 * - In the foreground nothing runs (the app's own links do the work), and a past Stop is forgotten.
 * - Going to the background with any agent busy starts it, unless the person stopped it since they last opened the app.
 * - It stops once every agent has been idle or done for `idleStopMs`, or after `maxMs` of running, whichever is first;
 *   after `maxMs` it stays off until the app is opened again.
 */
export const WATCHER_IDLE = { running: false, startedAt: 0, idleSince: null, stoppedByUser: false };

/**
 * @param {{running: boolean, startedAt: number, idleSince: number|null, stoppedByUser: boolean}} s
 * @param {{now: number, active: boolean, busy: number, stop?: boolean, idleStopMs: number, maxMs: number}} i
 * @returns {{running: boolean, startedAt: number, idleSince: number|null, stoppedByUser: boolean, reason?: string}}
 */
export function watcherStep(s, i) {
  if (i.active) return { ...WATCHER_IDLE, ...(s.running ? { reason: "foreground" } : {}) };
  if (i.stop) return { ...WATCHER_IDLE, stoppedByUser: true, reason: s.running ? "stopped" : undefined };
  if (!s.running) {
    if (i.busy > 0 && !s.stoppedByUser) return { running: true, startedAt: i.now, idleSince: null, stoppedByUser: false };
    return s;
  }
  // the cap holds until the person next opens the app (like Stop): a busy agent right after must not start a fresh watch
  if (i.now - s.startedAt >= i.maxMs) return { ...WATCHER_IDLE, stoppedByUser: true, reason: "max" };
  const idleSince = i.busy > 0 ? null : s.idleSince ?? i.now;
  if (idleSince != null && i.now - idleSince >= i.idleStopMs) return { ...WATCHER_IDLE, reason: "idle" };
  return { ...s, idleSince };
}

/** Busy agents across machines: working or waiting on the person. */
export const busyCount = terminalsByMachine =>
  Object.values(terminalsByMachine ?? {}).reduce((n, m) => n + Object.values(m?.terminals ?? {}).filter(t => ["working", "blocked"].includes(t?.status?.state)).length, 0);
