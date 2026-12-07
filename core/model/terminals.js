/**
 * One machine's terminals as the phone sees them, kept from hc's events.subscribe: the snapshot, then each event
 * ({ type, terminal, seq, data }: `created` carries the whole terminal, `removed` nothing, `foreground` the program
 * running in it now ({ argv, cwd, name, pid }), every other type the terminal fields that changed; `labels` replaces
 * the label set). harns links every machine itself (no hub), so a core's own remote
 * machines' terminals (`machine/t7`) are dropped.
 */

const local = (address) => typeof address === "string" && !address.includes("/");

/** A fresh state from events.subscribe's snapshot ({ seq, terminals }). */
export function fromSnapshot(snapshot) {
  const terminals = {};
  for (const t of snapshot.terminals ?? []) if (local(t.address)) terminals[t.address] = t;
  return { seq: snapshot.seq ?? 0, terminals };
}

/**
 * The state after one event (params of an `event` notification); older or repeated events change nothing. hc's
 * `finished` carries the exit facts but not `state`, so it sets "finished" itself: without that a finished terminal
 * stayed "live".
 */
export function applyEvent(state, event) {
  const { type, terminal: address, seq, data = {} } = event;
  if (!local(address) || (seq != null && seq <= state.seq)) return state;
  const terminals = { ...state.terminals };
  if (type === "created") terminals[address] = { ...data, address };
  else if (type === "removed") delete terminals[address];
  else if (!terminals[address]) return state;
  else if (type === "foreground") terminals[address] = { ...terminals[address], foreground: data };
  else if (type === "finished") terminals[address] = { ...withoutStatus(terminals[address]), ...data, state: "finished" };
  else if (type === "restarted") terminals[address] = { ...terminals[address], ...lifecycle(data), state: "live", restarts: (terminals[address].restarts ?? 0) + 1 };
  else terminals[address] = { ...terminals[address], ...lifecycle(data), labels: type === "labels" ? data.labels ?? {} : terminals[address].labels };
  return { seq: seq ?? state.seq, terminals };
}

/** A terminal without its program's status: hc's `finished` carries none, and nothing runs to be working or waiting. */
function withoutStatus(t) {
  const { status: _, ...rest } = t;
  return rest;
}

/** An event's fields, less a `state` that isn't a terminal's lifecycle (live/finished): only those may move it. */
function lifecycle(data) {
  if (!("state" in data) || data.state === "live" || data.state === "finished") return data;
  const { state: _, ...rest } = data;
  return rest;
}

/**
 * A `missed` notice (hc dropped events for a subscriber that fell behind): its fresh snapshot replaces the state, or
 * null when it carries none (then resubscribe). Events after it apply only above its seq, as for any snapshot.
 */
export function fromMissed(params) {
  const snap = params?.snapshot ?? params;
  return Array.isArray(snap?.terminals) ? fromSnapshot(snap) : null;
}

/** Whether a terminal's agent waits on the person (a question, a permission, a sign-in). */
export const needsYou = (t) => t?.status?.state === "blocked";

/** What a terminal is doing, from its status: working, blocked, done, idle, error — or "shell" without an agent status. */
export const activity = (t) => t?.status?.state ?? "shell";

/**
 * The tree the Machines tab draws: top-level terminals (no parent, or a parent that isn't here) newest first, each
 * with its children (sub-agents another started through hc) nested, oldest first under it as hc started them. A child
 * nests only under a parent that's drawn: one whose parent finished (hc run --outlive-parent) stands on its own.
 */
export function tree(state) {
  const all = Object.values(state.terminals).filter((t) => t.state !== "finished" || t.keep);
  const shown = new Set(all.map((t) => t.address));
  const byParent = new Map();
  for (const t of all) {
    const p = t.parent && t.parent !== t.address && shown.has(t.parent) ? t.parent : null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(t);
  }
  const build = (t, depth) => ({ terminal: t, depth, children: (byParent.get(t.address) ?? []).sort((a, b) => a.created_ms - b.created_ms).map((c) => build(c, depth + 1)) });
  return (byParent.get(null) ?? []).sort((a, b) => b.created_ms - a.created_ms).map((t) => build(t, 0));
}
