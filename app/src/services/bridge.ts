import Constants from "expo-constants";
import { AppRegistry, AppState } from "react-native";
import { HarnsBridge, type BridgeCall } from "harns-bridge";
import { HarnsSsh } from "harns-ssh";
import { isLive, programOf } from "@harns/core/model/agents.js";
import { recordedSessions } from "@harns/core/model/chat/session.js";
import { viaDaemon } from "@harns/core/model/harnesses/routing.js";
import { database } from "@/storage/db";
import { settingsDamaged } from "@/storage/mmkv";
import { useMachines, useSessions, useTerminals } from "@/stores";
import { agentActions, closeSession, descendants } from "./agent-actions";
import { readPrompt } from "./answer";
import { background } from "./background";
import { base64ToText as decode } from "./base64";
import {
  BridgeError, brief, countSessions, folderFor, hcNameFor, isShellTerm, listSessions, machineFor, machineNamed, parseArgs, pickSessions, pointing, programFor, recentTurns, resolve, screenText, sessionOf,
  tail, turnsOf, under, workingOrBlocked, type Care, type Listed, type Machine, type Session, type Target,
} from "./bridge-model";
import type { HcConn } from "./hc";
import { loginShell } from "./launch";
import { links } from "./links";
import { PROGRAMS_PROBE, choosesFolder, folderOptions, installedPrograms, programName, spaceFor, startAgent, startTerminal } from "./new-agent";
import { openAgent } from "./open-agent";
import { drain, queueMessage } from "./queue";
import { READ, SessionReader } from "./reading";
import { HARNESSES, send } from "./send";
import { sessionKey } from "./session-key";
import { viewing } from "./viewing";

/** The longest a call waits for links that aren't up yet, and how much longer for the rest once one is. */
export const LINKS_WAIT_MS = 8000;
export const OTHERS_WAIT_MS = 4000;
/** A machine that failed this often in a row is taken to be offline. */
const TRIES = 3;
/** JS answers this long before the caller is told "timeout", so it can say what happened. */
const MARGIN_MS = 700;
/** With less than this left nothing is started: the caller would be told it failed while it went through. */
const ENOUGH_MS = 1500;
/** How long links stay up after the last call in the background (Hoxus often asks again), and when they can't be trusted. */
export const LINGER_MS = 20_000;
export const STALE_MS = 15_000;
const LIST_LIMIT = { default: 30, max: 200 }, READ_CHARS = { default: 2400, max: 40_000 };

type Reply = { label: string; result: Record<string, unknown> };
/** One call's clock: what it may still wait, and whether there's time to do something. */
type Clock = { left(): number; act(): void };

const machinesNow = (): Machine[] => {
  const { machines, states } = useMachines.getState();
  return machines.map((m) => ({ id: m.id, name: m.name, state: states[m.id]?.state ?? "offline", ...(states[m.id]?.detail ? { detail: states[m.id].detail } : {}) }));
};
const sessionsNow = () => listSessions(machinesNow(), useTerminals.getState().byMachine, viewing.get());
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const foreground = () => AppState.currentState === "active";

// ─── Links: up for a call, down again after it when nothing else needs them ───

let lastUse = 0;

/** Calls being answered now. */
let running = 0;

function wake() {
  // never under another call: its link works, and starting over would cut it off
  const fresh = running === 1 && lastUse > 0 && !foreground() && !HarnsSsh.isWatching() && Date.now() - lastUse > STALE_MS;
  links.wake(fresh);
  lastUse = Date.now();
}

/** Whether a machine's link may yet come up soon: a first try often fails (the phone's network just woke) and the next gets through. */
const coming = (m: Machine) => m.state === "connecting" && (links.service(m.id)?.failures ?? 0) < TRIES;

/** Waits, for a bounded time, until no link of `ids` is still on its way up. */
async function linked(ids: string[], clock: Clock): Promise<void> {
  const until = Date.now() + Math.min(LINKS_WAIT_MS, clock.left() - ENOUGH_MS);
  let others = until;
  for (;;) {
    const asked = machinesNow().filter((m) => ids.includes(m.id));
    if (!asked.some(coming) || Date.now() >= Math.min(until, others)) return;
    if (others === until && asked.some((m) => m.state === "connected")) others = Date.now() + OTHERS_WAIT_MS;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const connOf = (machineId: string): HcConn | undefined => (useMachines.getState().states[machineId]?.state === "connected" ? links.service(machineId)?.conn ?? undefined : undefined);
const needConn = (s: Session): HcConn => {
  const conn = connOf(s.machineId);
  if (!conn) throw new BridgeError("offline", `${s.machine} isn't connected`);
  return conn;
};

/** The sessions of the machine named, or of every machine, once their links are up or have failed. */
async function listed(clock: Clock, named?: string): Promise<{ machines: Machine[]; all: Listed[] }> {
  const ids = named ? [machineNamed(machinesNow(), named).id] : machinesNow().map((m) => m.id);
  await linked(ids, clock);
  return { machines: machinesNow().filter((m) => ids.includes(m.id)), all: sessionsNow().filter(({ s }) => ids.includes(s.machineId)) };
}

const TARGET = { terminal: "string", query: "string", machine: "string", include_shells: "boolean" } as const;

/** The session a call is about. One not found while a machine is unreachable says so: it may be there. */
async function target(a: Target & { machine?: string }, clock: Clock, care: Care) {
  const { machines, all } = await listed(clock, a.machine);
  try {
    return resolve(all, a, viewing.get(), care);
  } catch (e) {
    const away = machines.filter((m) => m.state !== "connected");
    if (!(e instanceof BridgeError) || e.code !== "not_found" || !away.length) throw e;
    const whole = away.length === machines.length;
    throw new BridgeError(whole ? "offline" : "not_found", `${e.message}; not connected: ${away.map((m) => m.name).join(", ")}`, { notConnected: away });
  }
}

/** The session whose sub-tree is asked for, found as focus finds it; a plain terminal by name only when no agent has it. */
async function parentNamed(said: string, a: { machine?: string; include_shells?: boolean }, clock: Clock) {
  const to = { ...pointing(said), machine: a.machine };
  try {
    return await target(to, clock, "open");
  } catch (e) {
    if (!a.include_shells || !(e instanceof BridgeError) || !["not_found", "offline"].includes(e.code)) throw e;
    return target({ ...to, include_shells: true }, clock, "open");
  }
}

// ─── The methods ───

const METHODS: Record<string, (json: string, clock: Clock) => Promise<Reply>> = {
  async ping() {
    const machines = machinesNow();
    return { label: `harns, ${plural(machines.length, "machine")}`, result: { version: 1.2, appVersion: Constants.expoConfig?.version ?? "", machines } };
  },

  async status(_json, clock) {
    const { machines, all } = await listed(clock);
    const counts = countSessions(all), busy = workingOrBlocked(all);
    return {
      label: `${counts.working} working, ${counts.blocked} blocked, ${counts.total} in all`,
      result: { machines, activeSession: all.find(({ s }) => s.active)?.s ?? null, counts, workingOrBlocked: busy.slice(0, LIST_LIMIT.max) },
    };
  },

  async list(json, clock) {
    const a = parseArgs(json, { query: "string", machine: "string", parent: "string", status_filter: "string", include_sub_agents: "boolean", include_shells: "boolean", limit: "number" });
    const limit = Math.min(LIST_LIMIT.max, Math.max(1, Math.round(a.limit ?? LIST_LIMIT.default)));
    const top = a.parent ? await parentNamed(a.parent, a, clock) : null;
    const { machines, all } = await listed(clock, a.machine);
    const found = pickSessions(top ? under(all, top.found.s.id) : all, a, Boolean(top));
    return {
      label: `${plural(found.length, "session")}${top ? ` under ${top.found.s.title}` : ""}${a.query ? ` matching "${a.query}"` : ""}`,
      result: {
        sessions: found.slice(0, limit).map(({ s }) => s), total: found.length, machines,
        ...(top ? { parent: top.found.s, ...(top.others.length ? { alternatives: top.others.map((o) => brief(o.s)) } : {}) } : {}),
      },
    };
  },

  async focus(json, clock) {
    const { found: { s }, others } = await target(parseArgs(json, TARGET), clock, "open");
    return { label: `${s.title} on ${s.machine}`, result: { session: s, deepLink: s.deepLink, navigated: show(s), ...(others.length ? { alternatives: others.map((o) => brief(o.s)) } : {}) } };
  },

  async read(json, clock) {
    const a = parseArgs(json, { ...TARGET, max_chars: "number" });
    const max = Math.min(READ_CHARS.max, Math.max(200, Math.round(a.max_chars ?? READ_CHARS.default)));
    const { found, others } = await target(a, clock, "open");
    return { label: `${found.s.title} on ${found.s.machine}`, result: { session: found.s, ...(await readSession(found, max)), ...(others.length ? { alternatives: others.map((o) => brief(o.s)) } : {}) } };
  },

  async send(json, clock) {
    const a = parseArgs(json, { ...TARGET, message: "string" });
    if (!a.message) throw new BridgeError("invalid_args", "message is empty");
    const { found: { s, term } } = await target(a, clock, "act");
    const program = programOf(term), conn = connOf(s.machineId);
    // the log says which conversation a Codex daemon has open; it's read now, since a /new changes it
    const log = conn && program && viaDaemon(HARNESSES[program], term.status?.state, a.message) ? await transcript(s, term) : null;
    clock.act();
    if (!conn) {
      queueMessage(sessionKey(s.machineId, s.address, term.created_ms), { text: a.message, imagePaths: [], program });
      return { label: `Queued for ${s.title}: ${s.machine} isn't connected`, result: { session: s, queued: true } };
    }
    await send(conn, { program, terminal: s.address, status: term.status?.state ?? "idle", text: a.message, imagePaths: [], sessionPath: log?.path || undefined });
    return { label: `Sent to ${s.title} on ${s.machine}`, result: { session: s, queued: false } };
  },

  async interrupt(json, clock) {
    const { found: { s } } = await target(parseArgs(json, TARGET), clock, "act");
    const conn = needConn(s);
    clock.act();
    await agentActions(conn, s.address).interrupt();
    return { label: `Interrupted ${s.title} on ${s.machine}`, result: { session: s } };
  },

  async new_session(json, clock) {
    const a = parseArgs(json, { agent: "string", machine: "string", folder: "string", name: "string", task: "string", focus: "boolean" });
    const program = programFor(a.agent), task = a.task?.trim() ?? "";
    if (!program && task) throw new BridgeError("invalid_args", "A task needs an agent: a plain terminal would run it as a command");
    await listed(clock, a.machine);
    const m = machineFor(machinesNow(), a.machine, viewing.get()), conn = connOf(m.id);
    if (!conn) throw new BridgeError("offline", `${m.name} isn't connected`);
    const terms = Object.values(useTerminals.getState().byMachine[m.id]?.terminals ?? {});
    const cwd = program && !choosesFolder(program) ? "~" : folderFor(a.folder, folderOptions(terms, pastFolders(m.id)));
    if (program) {
      const probe = await conn.call("machine.exec", { argv: ["sh", "-c", loginShell(PROGRAMS_PROBE)], timeout: 10 });
      if (!installedPrograms(decode(probe?.stdout)).has(program)) throw new BridgeError("invalid_args", `${programName(program)} isn't installed on ${m.name}`);
    }
    clock.act();
    const address = program ? await startAgent(conn, { program, cwd, message: task, space: spaceFor(terms) }) : await startTerminal(conn, spaceFor(terms), cwd, hcNameFor(a.name, terms.map((t) => t.name)));
    // it runs from here on: a label or a look that fails doesn't make it a failure
    if (a.name) await agentActions(conn, address).rename(a.name).catch(() => {});
    const term = await conn.call("terminal.get", { terminal: address }).catch(() => null);
    const s = { ...sessionOf(m, { created_ms: Date.now(), ...term, address, labels: { ...term?.labels, ...(a.name ? { "harns.title": a.name.trim() } : {}) } }, {}, viewing.get()), ...(program ? { app: program, status: task ? "working" as const : "idle" as const } : {}) }; // it hasn't reported itself yet
    return { label: `Started ${s.title} on ${m.name}`, result: { session: s, deepLink: s.deepLink, navigated: a.focus !== false && show(s) } };
  },

  async close_session(json, clock) {
    const a = parseArgs(json, TARGET);
    if (!a.terminal && !a.query) throw new BridgeError("invalid_args", "Say which session to close: give terminal or query");
    const { found: { s } } = await target(a, clock, "act");
    const conn = needConn(s), terminals = useTerminals.getState().byMachine[s.machineId]?.terminals ?? {};
    const ended = descendants(s.address, terminals).map((t) => terminals[t]).filter(isLive), shells = ended.filter(isShellTerm).length;
    clock.act();
    await closeSession(conn, s.address, terminals);
    const still = await conn.call("terminal.get", { terminal: s.address }).catch((e: { kind?: string }) => { if (e.kind === "not_found") return null; throw e; });
    if (still?.state === "live") throw new BridgeError("error", `${s.title} is still running`);
    return { label: `Closed ${s.title} on ${s.machine}`, result: { session: s, closedSubAgents: ended.length - shells, closedShells: shells } };
  },
};

/** Opens the session's screen when harns is the app in front; otherwise Hoxus opens the deep link itself. */
function show(s: Session): boolean {
  if (!foreground()) return false;
  try {
    const open = viewing.get();
    if (open !== s.id) openAgent(s.machineId, s.address, open ? "replace" : "push");
    return true;
  } catch { return false; } // its screens aren't up yet
}

/** The folders of the machine's past sessions, as Past last listed them. */
function pastFolders(machineId: string): { cwd: string; at: number }[] {
  try {
    return database().getAllSync("SELECT cwd, MAX(at_ms) AS at FROM past_sessions WHERE machine_id = ? AND cwd != '' GROUP BY cwd ORDER BY at DESC LIMIT 100", machineId);
  } catch { return []; }
}

/** The session's conversation, read from its log now; null for a program harns can't read. */
async function transcript(s: Session, term: any) {
  const program = programOf(term);
  if (!program || !READ.has(program)) return null;
  const peers = Object.values(useTerminals.getState().byMachine[s.machineId]?.terminals ?? {}).filter((t) => programOf(t) === program).length - 1;
  let db = null;
  try { db = database(); } catch { /* read it whole */ }
  return new SessionReader({
    machineId: s.machineId, address: s.address, program, pid: term.pid, createdMs: term.created_ms, cwd: term.foreground?.cwd ?? term.cwd, peers: Math.max(0, peers), recorded: recordedSessions(term, HARNESSES[program]),
  }, () => connOf(s.machineId), db, () => {}).once();
}

/** What a session says lately: its conversation's last turns, else the end of its terminal; with the question it waits on. */
async function readSession({ s, term }: Listed, max: number) {
  const conn = connOf(s.machineId);
  const asks = conn && s.status === "blocked" ? await readPrompt(conn, s.address, programOf(term)).catch(() => null) : null;
  const question = asks ? { question: ([] as unknown[]).concat(asks.question ?? []).join("\n"), options: (asks.options ?? []).map((o: any) => String(o.label ?? "")) } : undefined;
  const log = await transcript(s, term);
  // read just now by the chat on screen, when this read found nothing
  const all = turnsOf(log?.messages.length ? log.messages : useSessions.getState().byKey[sessionKey(s.machineId, s.address, term.created_ms)]?.messages ?? []);
  if (all.length) {
    const { turns, truncated } = recentTurns(all, max);
    const who = { user: "User", assistant: s.title, agent: "Another agent" };
    return { source: "transcript", text: turns.map((t) => `${who[t.role]}: ${t.text}`).join("\n\n"), turns, truncated, fresh: log?.fresh ?? false, ...(question ? { waitingOn: question } : {}) };
  }
  if (!conn) throw new BridgeError("offline", `${s.machine} isn't connected, and harns has no copy of this session`);
  const screen = screenText(String((await conn.call("terminal.read", { terminal: s.address, lines: 200 }))?.text ?? ""));
  return { source: "terminal", text: tail(screen, max), turns: [], truncated: screen.length > max, fresh: true, ...(question ? { waitingOn: question } : {}) };
}

// ─── The envelope ───

/** An error as the envelope names it: ours as they are, hc's and send's by their kind. */
export function failureOf(e: unknown): Record<string, unknown> {
  if (e instanceof BridgeError) return { ok: false, code: e.code, error: e.message, ...e.extra };
  const { kind, code, message } = e as { kind?: string; code?: string; message?: string };
  if (code === "unconfirmed") return { ok: false, code: "timeout", error: "No answer yet: the message may already have arrived, so check before sending it again", maybeDone: true };
  if (code === "blocked" || kind === "blocked") return { ok: false, code: "error", error: "The agent is waiting on a question: answer it in harns first", reason: "blocked" };
  if (kind === "not_found") return { ok: false, code: "not_found", error: message ?? "Not found" };
  if (kind === "timeout") return { ok: false, code: "timeout", error: message ?? "Timed out", maybeDone: true };
  if (kind === "lost") return { ok: false, code: "offline", error: "The connection to the machine was lost", maybeDone: true };
  return { ok: false, code: "error", error: message || "Something went wrong" };
}

/** Runs one call and gives its envelope, always before its time is up. Never throws. */
export async function handle(method: string, json: string, timeoutMs: number): Promise<Record<string, unknown>> {
  const end = Date.now() + timeoutMs - MARGIN_MS;
  let acted = false;
  const clock: Clock = {
    left: () => end - Date.now(),
    act() {
      if (end - Date.now() < ENOUGH_MS) throw new BridgeError("timeout", "There was no time left: nothing was done");
      acted = true;
    },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Record<string, unknown>>((r) => {
    timer = setTimeout(() => r({ ok: false, code: "timeout", error: acted ? "No answer yet: it may still go through" : "The machine didn't answer in time: nothing was done", ...(acted ? { maybeDone: true } : {}) }), Math.max(0, end - Date.now()));
  });
  const run = async () => {
    const m = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
    if (!m) throw new BridgeError("invalid_args", `Unknown method: ${method}`);
    if (settingsDamaged()) throw new BridgeError("error", "harns can't read its settings: open harns to see what to do");
    return { ok: true, ...(await m(json, clock)) };
  };
  try {
    return await Promise.race([run().catch(failureOf), late]);
  } finally { clearTimeout(timer); }
}

// ─── Calls from the native side ───

let release: (() => void) | null = null;
let resting: ReturnType<typeof setTimeout> | null = null;

/** Nothing has called for a while: the headless task ends, and in the background the links close with it. */
function rest() {
  resting = null;
  if (!foreground() && !HarnsSsh.isWatching()) links.rest();
  release?.();
  release = null;
}

async function onCall(c: BridgeCall) {
  running++;
  if (resting) clearTimeout(resting);
  resting = null;
  let reply: Record<string, unknown>;
  try {
    // JS timers stop in the background without a headless task: hold one for as long as calls come
    if (!release) { release = () => {}; HarnsBridge.hold(); }
    wake();
    reply = await handle(c.method, c.args, c.timeoutMs);
  } catch (e) {
    reply = failureOf(e);
  }
  HarnsBridge.respond(c.id, JSON.stringify(reply));
  lastUse = Date.now();
  if (--running === 0) resting = setTimeout(rest, LINGER_MS);
  background(drain()); // links that came up for this call also carry what was queued for their agents
}

/** Answers Hoxus's calls from now on. Called once as JS starts (index.ts), screens or not. */
export function startBridge() {
  AppRegistry.registerHeadlessTask("HarnsBridge", () => () => new Promise<void>((done) => { if (release) release = done; else done(); }));
  AppState.addEventListener("change", (s) => { if (s === "background") lastUse = Date.now(); });
  HarnsBridge.addListener("onCall", (c) => background(onCall(c)));
  HarnsBridge.listen();
}
