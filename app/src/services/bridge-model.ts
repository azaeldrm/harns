import { PROGRAMS, agentView, isLive, programOf } from "@harns/core/model/agents.js";
import { STARTABLE, type Startable } from "./new-agent";
import { agentLink } from "./agent-link";

/** What the bridge answers Hoxus with, decided without a link or a screen: sessions, search, counts, checks of its arguments. */

export type BridgeCode = "not_found" | "offline" | "invalid_args" | "timeout" | "error";

/** A call the bridge refuses: the envelope's `code` and `error`, and anything else that helps Hoxus ask again. */
export class BridgeError extends Error {
  constructor(readonly code: BridgeCode, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export type Machine = { id: string; name: string; state: string; detail?: string };
export const STATUSES = ["blocked", "error", "working", "done", "idle", "shell"] as const;
export type Status = (typeof STATUSES)[number];
export type Brief = { id: string; title: string; status: Status; app: string };
/** A plain terminal an agent opened, as hc has it. */
export type Shell = { id: string; address: string; name?: string; app: string; cwd?: string };
export type Session = {
  id: string; machineId: string; machine: string; address: string; title: string; name?: string; app: string; status: Status;
  cwd?: string; template?: string; parent?: string; active: boolean; deepLink: string; subAgents?: number; activeSubAgents?: Brief[];
  /** How many plain terminals run under it, and the first of them. */
  shells?: number; childShells?: Shell[];
  /** Its machine isn't linked now: this is how harns last saw it. */
  stale?: true;
};
/** A session with what ordering and acting on it need; `sub` when another agent started it. */
export type Listed = { s: Session; term: any; since: number; sub: boolean };
const isShell = ({ s }: Listed) => s.status === "shell";

/** A name as people say it: lower case, no accents, and anything but letters and digits a space. */
export const plain = (v: string | null | undefined) => (v ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A terminal's status in the bridge's words, as the tree shows it: a plain terminal is "shell", one seen since it finished "idle". */
function statusOf(term: any): Status {
  const state = agentView(term).state;
  return (STATUSES as readonly string[]).includes(state) ? state as Status : "idle";
}

/** Whether a terminal is a plain one: no agent has reported itself in it, and none runs there. */
export const isShellTerm = (term: any) => statusOf(term) === "shell";

/** The program hc says runs in a terminal now, else the one it was started with ("bash", "python3"). */
const hcProgram = (term: any): string | undefined => term.foreground?.name || String(term.argv?.[0] ?? "").split("/").pop() || undefined;

/**
 * One terminal as a session. A parent that has ended is left out, so its child stands on its own (as the tree draws it).
 * A plain terminal is only what hc says of it: no harns label or screen title names it, and its parent is hc's even once ended.
 */
export function sessionOf(m: Machine, term: any, terminals: Record<string, any>, viewing: string | null): Session {
  const v = agentView(term), id = `${m.id}/${term.address}`, shell = isShellTerm(term), app = (shell ? null : programOf(term) ?? term.status?.app) ?? hcProgram(term) ?? "shell";
  const parent = term.parent && term.parent !== term.address && (shell || (terminals[term.parent] && isLive(terminals[term.parent]))) ? `${m.id}/${term.parent}` : undefined;
  return {
    id, machineId: m.id, machine: m.name, address: term.address, title: shell ? term.name || app : v.title || term.name || term.address,
    ...(term.name ? { name: term.name } : {}), app, status: statusOf(term),
    ...(v.cwd ? { cwd: v.cwd } : {}), ...(term.template ? { template: term.template } : {}), ...(parent ? { parent } : {}),
    active: viewing === id, deepLink: agentLink(m.id, term.address), ...(m.state === "connected" ? {} : { stale: true as const }),
  };
}

const ACTIVE: readonly Status[] = ["blocked", "working"];
const isActive = (s: Session) => ACTIVE.includes(s.status);
export const brief = (s: Session): Brief => ({ id: s.id, title: s.title, status: s.status, app: s.app });

const CHILD_SHELLS = 10;

/** What finds everything that runs under a session, whatever its depth, each before what is under it. */
function treeOf(all: Listed[]): (id: string) => Listed[] {
  const children = new Map<string, Listed[]>();
  for (const l of all) if (l.s.parent) children.set(l.s.parent, [...(children.get(l.s.parent) ?? []), l]);
  const below = (id: string, seen: Set<string>): Listed[] => (children.get(id) ?? []).filter((c) => !seen.has(c.s.id) && seen.add(c.s.id)).flatMap((c) => [c, ...below(c.s.id, seen)]);
  return (id) => below(id, new Set([id]));
}

/** The whole sub-tree of one session, without itself. */
export const under = (all: Listed[], id: string): Listed[] => treeOf(all)(id);

/**
 * Every live session on every machine, sub-agents too. One with agents under it says how many, and which are working or
 * blocked; plain terminals under it are counted and named apart.
 */
export function listSessions(machines: Machine[], byMachine: Record<string, { terminals?: Record<string, any> } | undefined>, viewing: string | null): Listed[] {
  const all = machines.flatMap((m) => {
    const terminals = byMachine[m.id]?.terminals ?? {};
    return Object.values(terminals).filter(isLive).map((term) => ({ s: sessionOf(m, term, terminals, viewing), term, since: term.status_ms ?? term.created_ms ?? 0, sub: false }));
  });
  const below = treeOf(all);
  const byId = new Map(all.map((l) => [l.s.id, l]));
  // an agent started from a plain terminal is a main session: what it would be under isn't listed
  const underAgent = (l: Listed, seen = new Set<string>()): boolean => {
    const up = l.s.parent && !seen.has(l.s.parent) ? byId.get(l.s.parent) : undefined;
    return Boolean(up) && (!isShell(up!) || underAgent(up!, seen.add(up!.s.id)));
  };
  for (const l of all) l.sub = underAgent(l);
  for (const { s } of all) {
    const tree = below(s.id), subs = tree.filter((l) => !isShell(l)).map((l) => l.s), shells = tree.filter(isShell).map((l) => l.s);
    if (shells.length) {
      s.shells = shells.length;
      s.childShells = shells.slice(0, CHILD_SHELLS).map(({ id, address, name, app, cwd }) => ({ id, address, ...(name ? { name } : {}), app, ...(cwd ? { cwd } : {}) }));
    }
    if (!subs.length) continue;
    s.subAgents = subs.length;
    const active = subs.filter(isActive);
    if (active.length) s.activeSubAgents = active.map(brief);
  }
  return all;
}

const rank = (s: Status) => STATUSES.indexOf(s);
/** Most urgent first, then the one that changed last; never by machine. */
const byUrgency = (a: Listed, b: Listed) => rank(a.s.status) - rank(b.s.status) || b.since - a.since || (a.s.id < b.s.id ? -1 : 1);

/** Words of a spoken request that name no session ("the login agent on hilltop"). */
const FILLER = new Set(["a", "agent", "agents", "an", "at", "in", "my", "of", "on", "one", "session", "sessions", "the", "that"]);

/** How well `query` names a session: 0 when one of its words is nowhere in it. Its title and name count most, then its folder. */
export function score(l: Listed, query: string): number {
  const q = plain(query), { s } = l;
  if (!q) return 0;
  if ([s.id, s.address, `${s.machine}/${s.address}`].some((x) => x.toLowerCase() === query.trim().toLowerCase())) return 1000;
  const names = [s.title, s.name].map(plain).filter(Boolean), folder = plain(s.cwd?.split("/").filter(Boolean).pop());
  if (names.includes(q)) return 900;
  const program = programOf(l.term);
  const fields: [string, number][] = [
    ...names.map((n): [string, number] => [n, 10]), [folder, 7], [plain(s.template), 6],
    [plain(`${s.app} ${isShell(l) ? "shell terminal" : ""} ${program ? PROGRAMS[program as keyof typeof PROGRAMS].name : ""}`), 5], [plain(s.address), 5],
    [plain(`${s.machine} ${s.machineId}`), 4], [plain(s.cwd), 3],
  ];
  const words = q.split(" "), telling = words.filter((w) => !FILLER.has(w)), asked = telling.length ? telling : words;
  let sum = 0;
  for (const w of asked) {
    const best = Math.max(0, ...fields.map(([f, weight]) => (f.split(" ").includes(w) ? weight : f.split(" ").some((x) => x.startsWith(w)) ? weight * 0.8 : f.includes(w) ? weight * 0.6 : 0)));
    if (!best) return 0;
    sum += best;
  }
  const phrase = asked.join(" ");
  return Math.round((sum / asked.length) * 10) + (names.some((n) => n.includes(phrase)) ? 500 : folder === phrase ? 400 : 0);
}

/** The sessions `query` names, best first; equally good ones most urgent first. */
export function search(all: Listed[], query: string): (Listed & { score: number })[] {
  return all.map((l) => ({ ...l, score: score(l, query) })).filter((l) => l.score > 0).sort((a, b) => b.score - a.score || byUrgency(a, b));
}

/** The machine an argument names: its id or name, else the only one whose name has it ("hilltop" for hilltop-compute). */
export function machineNamed(machines: Machine[], named: string): Machine {
  const q = plain(named);
  const exact = machines.filter((m) => m.id === named || plain(m.name) === q || plain(m.id) === q);
  const found = exact.length ? exact : q ? machines.filter((m) => plain(m.name).includes(q)) : [];
  if (found.length === 1 || exact.length) return found[0];
  throw new BridgeError(found.length ? "invalid_args" : "not_found", `${found.length ? "More than one machine matches" : "No machine is named"} "${named}"`, { machines: machines.map(({ id, name, state }) => ({ id, name, state })) });
}

export const STATUS_FILTERS = ["all", "attention", ...STATUSES] as const;
export type ListArgs = { query?: string; machine?: string; status_filter?: string; include_sub_agents?: boolean; include_shells?: boolean; limit?: number };

/**
 * `list`: every match of a query; without one, main sessions by urgency, with sub-agents where the filter asks for work
 * going on. Plain terminals only when asked for, and then all of them. `whole` takes sub-agents in any case.
 */
export function pickSessions(all: Listed[], a: ListArgs, whole = false): Listed[] {
  const filter = a.status_filter ?? "all";
  if (!(STATUS_FILTERS as readonly string[]).includes(filter)) {
    throw new BridgeError("invalid_args", `${filter === "running" ? 'There is no status_filter "running": use "working" for agents busy now, or "all" for every agent' : `"${filter}" isn't a status_filter`}. It is one of ${STATUS_FILTERS.join(", ")}`);
  }
  const wanted = filter === "all" ? (a.include_shells ? all : all.filter((l) => !isShell(l))) : all.filter(({ s }) => (filter === "attention" ? s.status === "blocked" || s.status === "done" : s.status === filter));
  if (a.query) return search(wanted, a.query);
  const subs = whole || (a.include_sub_agents ?? ["working", "blocked", "attention"].includes(filter));
  return wanted.filter((l) => subs || !l.sub || isShell(l)).sort(byUrgency);
}

/** How many agents there are and in what state; plain terminals are counted apart, in `shells`. */
export function countSessions(all: Listed[]) {
  const agents = all.filter((l) => !isShell(l)), subAgents = agents.filter(({ sub }) => sub).length;
  const of = (status: Status) => agents.filter(({ s }) => s.status === status).length;
  return {
    total: agents.length, primary: agents.length - subAgents, subAgents,
    working: of("working"), blocked: of("blocked"), done: of("done"), idle: of("idle"), error: of("error"), shells: all.length - agents.length,
  };
}

/** The sessions doing something or waiting on the person, the waiting first. */
export const workingOrBlocked = (all: Listed[]): Session[] => all.filter(({ s }) => isActive(s)).sort(byUrgency).map(({ s }) => s);

export type Target = { terminal?: string; query?: string; include_shells?: boolean };
/** What acting on the wrong session costs: "open" takes the best match, "act" needs one that is clearly meant. */
export type Care = "open" | "act";

/** Where an argument that may be either points: `t7` and `machine/t7` are addresses, anything else is a query. */
export const pointing = (said: string): Target => (/^(?:.*\/)?t\d[0-9a-z]*$/i.test(said.trim()) ? { terminal: said.trim() } : { query: said });

const candidates = (found: Listed[]) => ({ candidates: found.slice(0, 5).map(({ s }) => ({ ...brief(s), machine: s.machine })) });

/**
 * The session a call is about: the address given (`machine/t7` by the machine's id or name, or a bare `t7`), else the best
 * match of `query` (a plain terminal only when asked for), else the one open in harns. Two that match as well as each other are never guessed between when
 * something will be done to it.
 */
export function resolve(all: Listed[], t: Target, viewing: string | null, care: Care): { found: Listed; others: Listed[] } {
  if (t.terminal) {
    const slash = t.terminal.lastIndexOf("/"), address = t.terminal.slice(slash + 1).toLowerCase(), machine = slash < 0 ? null : t.terminal.slice(0, slash);
    const at = all.filter(({ s }) => s.address.toLowerCase() === address && (machine == null || s.machineId === machine || plain(s.machine) === plain(machine)));
    if (at.length === 1) return { found: at[0], others: [] };
    if (at.length) throw new BridgeError("invalid_args", `${t.terminal} is on more than one machine: give machine/address`, candidates(at));
    throw new BridgeError("not_found", `No session at ${t.terminal}`);
  }
  if (t.query) {
    const hits = search(t.include_shells ? all : all.filter((l) => !isShell(l)), t.query);
    if (!hits.length && !t.include_shells && search(all, t.query).length) throw new BridgeError("not_found", `Only plain terminals match "${t.query}": add include_shells, or give terminal`);
    if (!hits.length) throw new BridgeError("not_found", `No session matches "${t.query}"`);
    const level = hits.filter((h) => h.score === hits[0].score);
    if (care === "act" && level.length > 1) throw new BridgeError("invalid_args", `${level.length} sessions match "${t.query}" equally well: say which`, candidates(level));
    return { found: hits[0], others: hits.slice(1, 5) };
  }
  const open = viewing ? all.find(({ s }) => s.id === viewing) : undefined;
  if (!open) throw new BridgeError("invalid_args", "No session is open in harns: give terminal or query");
  return { found: open, others: [] };
}

const AGENT_WORDS: Record<string, Startable> = { claude: "claude-code", agy: "antigravity" };

/** The program `new_session` starts; null for a plain terminal. A name that isn't one is most likely a session's. */
export function programFor(agent: string | undefined): Startable | null {
  const key = (agent ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!key || key === "shell") return null;
  const program = (Object.hasOwn(AGENT_WORDS, key) ? AGENT_WORDS[key] : undefined) ?? STARTABLE.find((p) => p === key);
  if (program) return program;
  throw new BridgeError("invalid_args", `"${agent}" isn't an agent harns can start. To open an existing session use focus, or list with query "${agent}".`, { agents: [...STARTABLE, "shell"] });
}

/** The hc name for a plain terminal the person called `said`: hc takes 1 to 32 of a-z 0-9 - _, unlike an address (t7) and unique among live terminals. */
export function hcNameFor(said: string | undefined, taken: string[]): string | undefined {
  const base = plain(said).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^(?=t\d)/, "term-").slice(0, 28).replace(/-+$/, "");
  if (!base) return undefined;
  for (let n = 1; ; n++) { const name = n === 1 ? base : `${base}-${n}`; if (!taken.includes(name)) return name; }
}

/** Where `new_session` starts: the machine named, else the only one linked, else the one whose session is open in harns. */
export function machineFor(machines: Machine[], named: string | undefined, viewing: string | null): Machine {
  if (named) {
    const m = machineNamed(machines, named);
    if (m.state !== "connected") throw new BridgeError("offline", `${m.name} isn't connected`);
    return m;
  }
  const linked = machines.filter((m) => m.state === "connected");
  if (!linked.length) throw new BridgeError("offline", "No machine is connected");
  const viewed = linked.find((m) => viewing?.startsWith(`${m.id}/`));
  if (linked.length === 1 || viewed) return linked.length === 1 ? linked[0] : viewed!;
  throw new BridgeError("invalid_args", `Say which machine: ${linked.map((m) => m.name).join(", ")}`, { machines: linked.map(({ id, name }) => ({ id, name })) });
}

/** The folder said: a path as it is, else the known folder with that name; `~` when none is. */
export function folderFor(said: string | undefined, known: string[]): string {
  const f = said?.trim();
  if (!f) return "~";
  if (/^(\/|~($|\/)|[A-Za-z]:[\\/])/.test(f)) return f;
  const q = plain(f), last = (p: string) => plain(p.split(/[\\/]/).filter(Boolean).pop());
  const hit = known.find((p) => last(p) === q);
  if (hit) return hit;
  throw new BridgeError("invalid_args", `No known folder is called "${f}": give its full path`, { folders: known.slice(0, 10) });
}

export type Turn = { role: "user" | "assistant" | "agent"; text: string };

/** The conversation's messages as turns (tool calls, reasoning and notices left out); "agent" is another agent's message. */
export function turnsOf(messages: any[]): Turn[] {
  return messages.filter((m) => m?.kind === "message" && typeof m.text === "string" && m.text.trim())
    .map((m) => ({ role: m.role === "user" ? (m.from ? "agent" : "user") : "assistant", text: m.text.trim() }));
}

/** The newest turns that fit in `max` characters, oldest first; the newest one alone is cut at its start when it's longer. */
export function recentTurns(turns: Turn[], max: number): { turns: Turn[]; truncated: boolean } {
  const out: Turn[] = [];
  let left = max;
  for (const t of [...turns].reverse()) {
    if (t.text.length > left) {
      if (!out.length) out.push({ ...t, text: tail(t.text, max) });
      return { turns: out.reverse(), truncated: true };
    }
    out.push(t);
    left -= t.text.length;
  }
  return { turns: out.reverse(), truncated: false };
}

/** The last `max` characters, after "…" when something was cut. */
export const tail = (s: string, max: number) => (s.length <= max ? s : `…${s.slice(s.length - max + 1)}`);

/** Terminal text without escape sequences, box drawing around it or runs of blank lines. */
export const screenText = (s: string) => s
  // eslint-disable-next-line no-control-regex
  .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g, "").replace(/[\u2500-\u259f]+/g, " ")
  .split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

type Kind = "string" | "boolean" | "number";
/** The call's JSON argument with the fields the method knows, each of its type; empty strings and nulls count as left out. */
export function parseArgs<K extends string>(json: string, shape: Record<K, Kind>): Partial<Record<K, any>> {
  let given: unknown;
  try { given = JSON.parse(json || "{}"); } catch { throw new BridgeError("invalid_args", "The argument isn't JSON"); }
  if (!given || typeof given !== "object" || Array.isArray(given)) throw new BridgeError("invalid_args", "The argument isn't a JSON object");
  const out: Partial<Record<K, any>> = {};
  for (const [k, kind] of Object.entries(shape) as [K, Kind][]) {
    const v = (given as Record<string, unknown>)[k];
    if (v == null || (typeof v === "string" && !v.trim())) continue;
    if (typeof v !== kind || (kind === "number" && !Number.isFinite(v))) throw new BridgeError("invalid_args", `${k} must be a ${kind}`);
    out[k] = v;
  }
  return out;
}
