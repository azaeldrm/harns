/**
 * When the chat's tick runs. It used to run every 100 ms; now it runs when what it looks at changes (render notices,
 * through tickSignature), when something it waits for falls due (each part's wakeAt), and on a slow safety net, so a
 * chat with nothing pending doesn't wake at all.
 */

/** The soonest a tick follows another for a deadline, in ms: the old timer's period, so one already past can't spin. */
export const TICK_MS = 100;

/**
 * How often the tick runs whatever else happens, in ms: a safety net for anything the signature or a deadline misses,
 * which then shows this much late instead of never.
 */
export const SAFETY_MS = 2000;

/** The earliest of `times` (ms timestamps, nulls and non-numbers left out), or Infinity when there are none. */
export function earliest(times) {
  let min = Infinity;
  for (const at of times) if (typeof at === "number" && at < min) min = at;
  return min;
}

/**
 * When the next tick is due after one at `now`, for the deadlines `times`: the earliest, but no sooner than TICK_MS
 * from now; Infinity when nothing is pending.
 */
export function nextTick(now, times) {
  const at = earliest(times);
  return at === Infinity ? Infinity : Math.max(at, now + TICK_MS);
}

/**
 * When a render asks for the tick (an ms timestamp, or Infinity): now when its inputs changed or a check is `owed`;
 * TICK_MS from now when only `diagrams` wait to be drawn, so Pele's batches (each one blocks the script) stay spaced
 * as the old timer spaced them; else the next of `deadlines` (nextTick).
 */
export function tickDue({ now, owed, diagrams, deadlines }) {
  if (owed) return now;
  const next = nextTick(now, deadlines);
  return diagrams ? Math.min(next, now + TICK_MS) : next;
}

/**
 * What the chat's glance compares, as a string: the focus (`focus`), which of Chat and Terminal the stack shows
 * (`view`), and the shared mode, visit and CHAT_KEYS (`keys`).
 */
export function glanceSignature(focus, view, keys = []) {
  const f = focus ?? {};
  return [f.space, f.tab, f.terminal, f.shown, f.pane, view, ...keys].map(x => String(x ?? "")).join("|");
}

/**
 * One agent's facts the tick acts on, as a line: `key` is its chat key, and its status, activity, turn, when its
 * status last changed, its process and the pane it is shown in as a sub-agent follow.
 */
export function targetFact(t, key) {
  return t ? `${key}|${t.status}|${t.activity}|${t.turn}|${t.statusMs}|${t.pid}|${t.parentPane ?? ""}` : "-";
}

/**
 * Everything the tick reads from herdr, as one string that changes when any of it does: the focus (`focus`), which of
 * Chat and Terminal the stack shows (`view`), the shared values it follows (`keys`), whether the window is active,
 * the terminals' addresses, the agents' facts (targetFact lines) and the view's own state it watches (`local`).
 */
export function tickSignature({ focus, view, keys, active, terminals = [], facts = [], local = [] }) {
  const f = focus ?? {};
  return [
    `${f.space ?? ""}:${f.tab ?? ""}:${f.terminal ?? ""}:${f.shown ?? ""}:${f.pane ?? ""}`,
    view ?? "",
    JSON.stringify(keys ?? null),
    String(active),
    terminals.join(","),
    facts.join(";"),
    local.map(x => String(x)).join(","),
  ].join("\n");
}

const ids = new WeakMap();
let lastId = 0;

/** A number standing for object `o` while it lives (0 for none), so a signature can tell one object from another. */
export function idOf(o) {
  if (!o || typeof o !== "object") return 0;
  let id = ids.get(o);
  if (!id) ids.set(o, id = ++lastId);
  return id;
}

/**
 * One pending tick at a time: `at(cx, when)` makes sure `run(cx)` is called by `when` (an ms timestamp), moving the
 * pending one sooner, never later, and calling it once however many ask. A tick that runs is no longer pending, so
 * what it asks for next is scheduled afresh.
 */
export class Waker {
  constructor(run) {
    this.run = run;
    this.due = Infinity;
    this.task = null;
    this.token = 0;
  }

  /** Makes sure the tick runs by `when` (now when not given); `now` is the time it is. */
  at(cx, when = Date.now(), now = Date.now()) {
    if (!(when < this.due)) return;
    try { this.task?.cancel?.(); } catch {}
    this.due = when;
    const token = ++this.token;
    this.task = cx.timer.after(Math.max(0, when - now), cx => {
      if (token !== this.token) return;
      this.task = null; this.due = Infinity;
      this.run(cx);
    });
  }
}
