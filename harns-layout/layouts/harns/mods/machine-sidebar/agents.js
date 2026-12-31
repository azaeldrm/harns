/**
 * What the phone's machine tree shows for each terminal, from hc's facts: which program runs (an agent harns can read,
 * or a plain terminal), the card's title, folder, state and pin, and the tree flattened into rows with the lead marks
 * (│ ├ └) its lines are drawn from.
 */
import { nameOfSession, nameOfSub } from "./session-title.js";
import { folderName } from "./paths.js";
import { sortByOrder } from "./agent-order.js";

/**
 * The agent programs harns can read, by key: the name shown and the names their process or hc's app go by (hc names
 * Antigravity's app `antigravity`, and the process launched as `agy` shows as that).
 */
export const PROGRAMS = {
  "claude-code": { name: "Claude Code", match: ["claude", "claude-code"] },
  codex: { name: "Codex", match: ["codex"] },
  pi: { name: "Pi", match: ["pi"] },
  opencode: { name: "OpenCode", match: ["opencode"] },
  hermes: { name: "Hermes", match: ["hermes"] },
  antigravity: { name: "Antigravity", match: ["antigravity", "agy"] },
  perplexity: { name: "Perplexity", match: ["perplexity"] },
};

/** The agent program a terminal runs, from its status (the agent reports itself) or what runs in it now; null for a plain terminal. */
export function programOf(t) {
  const names = [t?.status?.app, t?.foreground?.name, t?.foreground?.argv?.[0], t?.argv?.at?.(-1), t?.argv?.[0]]
    .filter(Boolean).map((s) => String(s).split("/").at(-1).toLowerCase());
  for (const [key, p] of Object.entries(PROGRAMS)) if (names.some((n) => p.match.includes(n))) return key;
  return null;
}

/**
 * Whether a finished agent's last turn hasn't been looked at: herdr calls an agent done only while its terminal's
 * `herdr.seen` label is below its turn (seeing its chat or terminal raises it); once seen it's idle.
 */
export function unseen(t) {
  if (t?.status?.state !== "done") return false;
  const seen = Number(t?.labels?.["herdr.seen"] ?? 0);
  return (t?.turn ?? 0) > (Number.isFinite(seen) ? seen : 0);
}

/** The label that marks a finished agent seen at its current turn (as the desktop's chat sets it), or null if it is. */
export function seenLabels(t) {
  return unseen(t) && Number.isFinite(t?.turn) ? { "herdr.seen": String(t.turn) } : null;
}

/**
 * What to call an agent's session, as the desktop does: its terminal title (sessionTitle), else the title its harness
 * keeps with the conversation (`t.loggedTitle`, which the phone sets from the reader's meta.title, for this terminal's
 * start only: agy sets no terminal title), else its terminal's name. A sub-agent is named by nameOfSub, the rule the
 * desktop's sub-agent rows share.
 */
function sessionName(t, pane) {
  return (t?.parent ? nameOfSub : nameOfSession)(pane, { logged: t?.loggedTitle, name: t?.name });
}

/**
 * One terminal as a card or row. A finished sub-session reads as idle: it reports to the agent that started it, so its
 * finishing shows no check (as the desktop's sidebar).
 */
export function agentView(t) {
  const program = programOf(t);
  const cwd = t?.foreground?.cwd ?? t?.cwd ?? "";
  const title = t?.labels?.["harns.title"] ? t.labels["harns.title"] : program
    ? sessionName(t, { program: { name: PROGRAMS[program].name, key: program }, title: t.title, app: t.status?.app, cwd }) || PROGRAMS[program].name
    : t?.foreground?.name ?? t?.name ?? "shell";
  return {
    address: t.address,
    program,
    title,
    folder: folderName(cwd) || "~",
    cwd,
    state: t?.status?.state === "done" && (t?.parent || !unseen(t)) ? "idle" : t?.status?.state ?? (program ? "idle" : "shell"),
    needsYou: t?.status?.state === "blocked",
    pinned: Boolean(t?.labels?.["herdr.pinned"]),
    turn: t?.turn ?? 0,
    statusMs: t?.status_ms ?? null,
    createdMs: t?.created_ms ?? 0,
  };
}

/** Whether a terminal is still running: anything but finished (hc lists finished ones too). */
export const isLive = (t) => t?.state !== "finished";

/**
 * The tree without finished terminals (nothing to attach to, nothing to close; they're under Past): a live child of a
 * finished one takes its place, so no live agent goes missing with its parent.
 */
export function liveNodes(nodes) {
  return nodes.flatMap((n) => isLive(n.terminal) ? [{ ...n, children: liveNodes(n.children ?? []) }] : liveNodes(n.children ?? []));
}

/**
 * The tree (from terminals.tree) as rows: each machine's agents first (pinned ones on top, ordered by `order` when
 * given via `keyOf`, else newest first), each followed by its sub-agents with their lead marks (one per level: "│"
 * continue, "" nothing, then "├" or "└" for the row itself), then its plain terminals. Each row's `trunk` is the
 * machine's line there, in the same marks: its agents and terminals curve off it (├, └ for the last); a sub-agent hangs
 * from its parent, so the line only passes it (│), and below the machine's last own row there's none (""). The desktop
 * draws an agent and its sub-agents as one block, so its line never meets them; flat rows need this.
 * @returns {{ kind: "agent" | "sub" | "terminal", view: any, marks: string[], trunk: string }[]}
 */
export function machineRows(roots, order, keyOf = (t) => t.address) {
  const top = liveNodes(roots).map((n) => ({ n, v: agentView(n.terminal) }));
  const rawAgents = top.filter((x) => x.v.program);
  const ordered = order?.length ? sortByOrder(rawAgents, order, (x) => keyOf(x.n.terminal)) : rawAgents;
  const agents = [...ordered.filter((x) => x.v.pinned), ...ordered.filter((x) => !x.v.pinned)];
  const shells = top.filter((x) => !x.v.program);
  const rows = [];
  const subs = (node, lead) => node.children.forEach((c, i) => {
    const last = i === node.children.length - 1;
    rows.push({ kind: "sub", view: agentView(c.terminal), marks: [...lead, last ? "└" : "├"] });
    subs(c, [...lead, last ? "" : "│"]);
  });
  for (const { n, v } of agents) { rows.push({ kind: "agent", view: v, marks: [] }); subs(n, []); }
  for (const { v } of shells) rows.push({ kind: "terminal", view: v, marks: [] });
  let lastTop = -1;
  rows.forEach((r, i) => { if (r.kind !== "sub") lastTop = i; });
  rows.forEach((r, i) => { r.trunk = i > lastTop ? "" : r.kind === "sub" ? "│" : i === lastTop ? "└" : "├"; });
  return rows;
}

/** How urgent each state is, as the desktop ranks a folded group's mark (needs you, done, working, idle). */
export const STATUS_RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

/**
 * The most urgent state among a machine's rows (a folded machine shows it beside its count), or null when none is
 * more than idle.
 * @returns {string | null}
 */
export function topStatus(rows) {
  let top = null;
  for (const r of rows) if ((STATUS_RANK[r.view.state] ?? 0) > (STATUS_RANK[top] ?? 0)) top = r.view.state;
  return top === "idle" ? null : top;
}
