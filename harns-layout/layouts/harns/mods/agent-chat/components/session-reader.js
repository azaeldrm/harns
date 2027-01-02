import { appHome, watchFolder, shared, setShared, terminals } from "herdr";
import { mkdir, readFile, writeFile } from "fs/promises";
import { sessionOf, chatKey } from "../common.js";
import { base64Utf8, onWindows, python, runsWindows } from "../platform.js";
import { target, agentTargets, subAgentTargets, readScreen } from "../terminal.js";
import { supportedNames } from "../harnesses/index.js";
import { justOpened } from "../opened.js";
import { preparedRead } from "../chat-rows.js";
import { Kept } from "../kept.js";
import { hash } from "../hash.js";
import { openedStore } from "../draft.js";
import { blankSession, parseReaderInSlices, readerArgs, readerFiles, embeddedReader, readerFromFile, readerFromFolder, compressProgram, compressedReader, readerProgram, batchProgram, batchRuns, splitBatch, parseReader } from "../model/session.js";
import { menuArgs } from "../model/skills.js";
import { runsWith } from "../model/runs-with.js";

const SESSIONS_KEPT = 32;
const READ_AFTER = [1000, 4000];
const QUIET_EVERY = 1500;
const IDLE_REMOTE_EVERY = 5000;
/** How long a cached idle local session stays fresh across rapid switches without forcing another read, in ms. */
const WARM_FRESH_MS = 3000;
/** How long folder watch bursts coalesce before triggering a read, in ms. */
const WATCH_COALESCE_MS = 150;

/** How often a machine's working sub-agents have their context read, in ms (else when one starts or ends a turn). */
const SUBS_EVERY = 30000;
const WAIT_EVERY = 3000;
const RETRY_AFTER = 5000;
/** When a first read that never answered is given up for another, in ms: past exec's own 30 s. */
const LOST_AFTER = 40000;
const STALE_AFTER = 3000, CHECK_AFTER = 300, SILENT_AFTER = 5000;
const paths = new Kept("paths", 200);

const readerTexts = new Map();
const readerBase64s = new Map();
/**
 * The session reader as one script: readers/*.py joined in manifest order for `mode`, so another machine runs it from
 * one `python3 -c` and local runs can cache a compiled `.pyc` module.
 */
async function readerJoined(mode = "all") {
  if (!readerTexts.has(mode)) {
    const dir = `${appHome()}/mods/agent-chat/readers`;
    const order = JSON.parse(await readFile(`${dir}/manifest.json`, "utf8"));
    readerTexts.set(mode, (await Promise.all(readerFiles(order, mode).map(f => readFile(`${dir}/${f}`, "utf8")))).join("\n"));
  }
  return readerTexts.get(mode);
}

async function readerSource(mode = "poll") {
  if (!readerBase64s.has(mode)) readerBase64s.set(mode, base64Utf8(await readerJoined(mode)));
  return readerBase64s.get(mode);
}

let cachedLocal = null;
/** Writes the joined reader once into cache/agent-chat so local Python runs reuse its compiled `.pyc` bytecode. */
async function localReaderCode(folder) {
  if (cachedLocal) return cachedLocal;
  try {
    const source = await readerJoined("all");
    const modName = `read_session_${hash(source)}`;
    const dir = `${appHome()}/cache/agent-chat`;
    const file = `${dir}/${modName}.py`;
    let existing = null;
    try { existing = await readFile(file, "utf8"); } catch {}
    if (existing !== source) {
      await mkdir(dir, { recursive: true });
      await writeFile(file, source, "utf8");
    }
    cachedLocal = readerFromFile(base64Utf8(file), modName);
    return cachedLocal;
  } catch {
    return readerFromFolder(folder);
  }
}

const readerCompressed = new Map();
/** The reader's source for `mode` compressed by this computer's Python, once; null when that can't run. */
async function compressedSource(folder, mode = "poll") {
  if (!readerCompressed.has(mode)) {
    const r = await python(["-c", compressProgram(folder, mode)]).catch(() => null);
    if (r?.code === 0 && r.stdout.trim()) readerCompressed.set(mode, r.stdout.trim());
  }
  return readerCompressed.get(mode) ?? null;
}

/**
 * The reader for a Python run on `machine` in `mode` (`"poll"`, `"skills"`, or `"daemon"`), whatever systems the two
 * run: this computer loads a cached `.pyc` copy of the joined reader (falling back to reading the mod's folder), and
 * other machines get the mode's subset compressed, which fits Windows' command line at either end. Whole only where
 * this computer's Python couldn't compress it.
 */
async function readerCode(machine, mode = "poll") {
  const folder = base64Utf8(`${appHome()}/mods/agent-chat/readers`);
  if (!machine) return localReaderCode(folder);
  const compressed = await compressedSource(folder, mode);
  return compressed ? compressedReader(compressed) : embeddedReader(await readerSource(mode));
}

const NO_PYTHON = { code: 0, stdout: `NOTE|${encodeURIComponent("Reading conversations on Windows needs Python 3 (python.org, or the py launcher).")}\n`, stderr: "" };

async function runReader(t, at) {
  const boot = readerProgram(await readerCode(t.machine));
  return (await python(["-c", boot, ...readerArgs(t, at)], t.machine ? { on: t.machine } : undefined)) ?? NO_PYTHON;
}

/** One request to the agent's daemon on its machine, through the reader: its answer, or { error }. */
export async function askDaemon(t, request) {
  const boot = readerProgram(await readerCode(t.machine, "daemon"));
  const r = await python(["-c", boot, "--app", t.harness.reader, "--daemon", JSON.stringify(request)], t.machine ? { on: t.machine } : undefined).catch(e => ({ code: 1, stdout: "", stderr: String(e) }));
  const line = (r?.stdout ?? "").split(/\r?\n/).find(l => l.startsWith("DAEMON|"));
  if (!line) return { error: (r?.stderr || "no answer").trim().split("\n").at(-1) };
  try { return JSON.parse(decodeURIComponent(line.slice(7))); } catch { return { error: "an answer in an unknown form" }; }
}

/** The reader's list of an agent's skills and the commands added to its harness, run on the agent's machine. */
export async function readSkills(t, path) {
  const boot = readerProgram(await readerCode(t.machine, "skills"));
  const args = ["--app", t.harness.reader, "--pid", String(t.pid), ...menuArgs(t.harness)];
  if (t.cwd) args.push("--cwd", t.cwd);
  if (path) args.push("--known", path);
  return python(["-c", boot, ...args], t.machine ? { on: t.machine } : undefined);
}

/** How long one machine's background batch may take, in ms: a busy machine's sessions outlast exec's 30 s default. */
const BATCH_TIMEOUT = 180000;

/** The longest command line Windows runs (32,767 characters), less room for the command's own words. */
const COMMAND_ROOM = 32000;

/** The longest single argument Linux takes (128 KB), less a margin. */
const ARGUMENT_ROOM = 120000;

/**
 * Reads several sessions on one machine (null: this one) in Python runs of as many as fit a command line (Windows' when
 * either end runs it, the reader riding in it; else one argument); each one's output, or null where its run failed.
 */
async function runReaders(machine, list) {
  const program = batchProgram(await readerCode(machine));
  const room = onWindows() || await runsWindows(machine) ? COMMAND_ROOM - program.length : ARGUMENT_ROOM;
  const outs = [];
  for (const run of batchRuns(list.map(([t, at]) => readerArgs(t, at)), room, base64Utf8)) {
    const r = await python(["-c", program, base64Utf8(JSON.stringify(run))], { ...(machine ? { on: machine } : {}), timeout: BATCH_TIMEOUT }).catch(() => null);
    const got = r?.code === 0 ? splitBatch(r.stdout) : [];
    outs.push(...run.map((_, i) => got[i] ?? null));
  }
  return outs;
}

/** Other agents of the same program on the same machine (the reader tells sessions apart by them). */
function peersOf(t, all = [...agentTargets(), ...subAgentTargets()]) {
  return all.filter(a => a.app === t.app && a.address !== t.address && a.machine === t.machine).length;
}

/**
 * Whether any path in a folder-watch batch touches the active session's log (exact file, SQLite WAL/journal sidecar,
 * or the watched directory itself on watcher overflow), ignoring sibling sessions' logs in the same folder.
 */
export function matchesWatch(path, changed) {
  if (!path || !Array.isArray(changed) || !changed.length) return false;
  const norm = p => String(p ?? "").replace(/[\\/]+$/, "").toLowerCase();
  const baseOf = p => norm(p).replace(/^.*[\\/]/, "");
  const full = norm(path);
  const dir = full.replace(/[\\/][^\\/]*$/, "");
  const base = baseOf(full);
  return changed.some(raw => {
    const p = norm(raw);
    if (!p) return false;
    if (p === full || p === dir) return true;
    const b = baseOf(p);
    return b === base || b === `${base}-wal` || b === `${base}-journal`;
  });
}

export class SessionReader {
  /**
   * The shown conversation and the others kept in memory: read from the agents' logs, here and on other machines, and
   * kept fresh. `host` is the view: its `card` (to read a question when the agent changes), `list` (to follow new
   * messages), `isCompacting()` and `checkScreenCompact()` (to keep reading while a compaction runs), and
   * `wake(cx, at)` (to have the view's tick run by `at` once a read starts or ends, as wakeAt then has new deadlines).
   */
  constructor(host) {
    this.host = host;
    this.session = blankSession();
    this.session.note = "Loading conversation…";
    this.key = ""; this.lastRead = 0; this.sessions = new Map();
    this.facts = null; this.dueReads = [];
  }

  /**
   * Shares what a session's log says that the other mods show, by the agent's address: the context used (its newest
   * reply's tokens of the model's window, runsWith) as `herdr-chat.context` { percent, updatedAt }, and the title its
   * harness keeps with it as `herdr-chat.titles` { title, updatedAt }. The chat reads every agent's session, so nothing
   * is installed on the machines for them.
   */
  shareFacts(t, s) {
    const percent = runsWith(s.meta, t.harness).context?.share, title = s.meta?.title;
    this.shareFact("herdr-chat.context", t, percent == null ? null : { percent });
    this.shareFact("herdr-chat.titles", t, title ? { title } : null);
  }

  /**
   * Keeps `value` (null: none) for agent `t` in shared `key`. Written when it changes or the one there is an earlier
   * terminal's at the same address; terminals gone from a connected machine are left out then.
   */
  shareFact(key, t, value) {
    const all = { ...(shared(key) ?? {}) }, held = all[t.address];
    if (!value ? !held : held && held.updatedAt * 1000 >= t.created && Object.keys(value).every(k => held[k] === value[k])) return;
    if (!value) delete all[t.address];
    else all[t.address] = { ...value, updatedAt: Date.now() / 1000 };
    const hostOf = a => a.includes("/") ? a.split("/")[0] : "";
    const terms = terminals(), hosts = new Set(terms.map(x => hostOf(x.address))), live = new Set(terms.map(x => x.address));
    for (const a of Object.keys(all)) if (hosts.has(hostOf(a)) && !live.has(a)) delete all[a];
    setShared(key, all);
  }

  /**
   * Has the context of sub-agents read (readSubAgents) on the machines where one came, or started or ended a turn, and
   * every SUBS_EVERY where one works.
   */
  noticeSubAgents(cx) {
    const at = Date.now(), subs = subAgentTargets();
    const now = new Map(subs.map(t => [chatKey(t), `${t.status}|${t.turn}`]));
    this.subDue ??= []; this.subReadAt ??= new Map(); this.subReading ??= new Set();
    for (const t of subs) {
      if (this.subFacts?.get(chatKey(t)) !== now.get(chatKey(t))) for (const ms of READ_AFTER) this.subDue.push({ machine: t.machine, at: at + ms });
      else if (t.status === "working" && at - (this.subReadAt.get(t.machine) ?? 0) >= SUBS_EVERY) this.subDue.push({ machine: t.machine, at });
    }
    this.subFacts = now;
    this.subWorking = new Set(subs.filter(t => t.status === "working").map(t => t.machine));
    const ready = new Set(this.subDue.filter(d => d.at <= at && !this.subReading.has(d.machine)).map(d => d.machine));
    this.subDue = this.subDue.filter(d => d.at > at || !ready.has(d.machine));
    for (const machine of ready) this.readSubAgents(cx, machine, subs.filter(t => t.machine === machine && t.pid));
  }

  /**
   * Shares the context of a machine's sub-agents from brief reads (what each runs with, no messages): their
   * conversations aren't shown here, so nothing but where each one's log is stays in memory.
   */
  readSubAgents(cx, machine, subs) {
    this.subReadAt.set(machine, Date.now());
    if (!subs.length) return;
    this.subReading.add(machine);
    this.subPaths ??= new Map();
    cx.spawn(async cx => {
      try {
        const peers = [...agentTargets(), ...subAgentTargets()];
        const list = subs.map(t => ({ key: chatKey(t), t, at: { path: "", hint: "", ...this.subPaths.get(chatKey(t)), offset: 0, peers: peersOf(t, peers), brief: true } }));
        const outs = await runReaders(machine, list.map(x => [x.t, x.at]));
        for (const [i, x] of list.entries()) {
          if (outs[i] == null) continue;
          let r = parseReader(outs[i]);
          if (!r.path && r.need) r = await this.readByScreen(x, cx) ?? r;
          if (!r.path) continue;
          this.subPaths.set(x.key, { path: r.path, hint: r.hint ?? "" });
          this.shareFacts(x.t, r);
        }
        for (const key of this.subPaths.keys()) if (!this.subFacts.has(key)) this.subPaths.delete(key);
      } catch {} finally { this.subReading.delete(machine); this.host.wake?.(cx); }
    });
  }

  /** Reads what changed in herdr's agent list since the last look: the session on screen, others in the background. */
  noticeAgents(cx) {
    this.noticeSubAgents(cx);
    const front = target(), all = [...agentTargets(), ...(front?.parentPane ? [front] : [])];
    const now = new Map(all.map(t => [chatKey(t), `${t.status}|${t.activity}|${t.turn}|${t.statusMs}`]));
    const bgNow = new Map(all.map(t => [chatKey(t), `${t.status}|${t.turn}`]));
    const first = !this.facts;
    const at = Date.now();
    for (const t of all) {
      const key = chatKey(t);
      if (key === this.key) {
        if (!first && this.facts.get(key) === now.get(key)) continue;
        this.shownChangedAt = at;
        if (!first) { this.read(cx); this.host.card.read(cx, t); }
        for (const ms of READ_AFTER) this.dueReads.push({ key, at: at + ms });
      } else if (!first && this.bgFacts?.get(key) !== bgNow.get(key)) {
        for (const ms of READ_AFTER) this.dueReads.push({ machine: t.machine, at: at + ms });
      }
    }
    this.facts = now;
    this.bgFacts = bgNow;
    if (first) { this.warm(cx); return; }
    if (this.reading === this.key && this.key && !this.session.messages.length && at - this.lastRead >= LOST_AFTER) this.retry(cx);
    const shown = all.find(t => chatKey(t) === this.key);
    const compacting = Boolean(this.host.isCompacting?.(shown));
    const busy = shown?.status === "working" || shown?.status === "blocked" || compacting;
    this.shownState = { busy, remote: Boolean(shown?.remote) };
    if (busy && at - Math.max(this.shownChangedAt ?? 0, this.quietReadAt ?? 0) >= QUIET_EVERY) {
      this.quietReadAt = at;
      const polled = shown.remote || this.unwatched === this.key;
      if ((polled && shown.status === "working") || compacting) this.read(cx);
      this.host.card.read(cx, shown);
    } else if (shown?.remote && at - Math.max(this.lastRead ?? 0, this.shownChangedAt ?? 0) >= IDLE_REMOTE_EVERY) {
      this.read(cx);
      this.host.checkScreenCompact?.(cx, shown);
    }
    const ready = this.dueReads.filter(d => d.at <= at);
    if (!ready.length) return;
    this.dueReads = this.dueReads.filter(d => d.at > at);
    if (ready.some(d => d.key !== undefined && d.key === this.key)) this.read(cx);
    const machines = new Set(ready.filter(d => d.key === undefined).map(d => d.machine));
    if (machines.size) this.warm(cx, machines);
  }

  /**
   * When noticeAgents next has something to do, as ms timestamps for the view's tick (wake.js): the reads due
   * (dueReads, subDue), working sub-agents' SUBS_EVERY reads, the quiet and idle re-reads of the agent shown, giving up
   * a first read that never answered (LOST_AFTER), and the moments a slow read's cue turns to "checking" and "silent".
   * Reads due on a machine still being read are left out, as is the idle re-read while a read is under way: their
   * reads' ends wake the tick (host.wake).
   */
  wakeAt(now) {
    const times = this.dueReads.map(d => d.at);
    for (const d of this.subDue ?? []) if (!this.subReading?.has(d.machine)) times.push(d.at);
    for (const m of this.subWorking ?? []) if (!this.subReading?.has(m)) times.push((this.subReadAt?.get(m) ?? 0) + SUBS_EVERY);
    const reading = Boolean(this.key) && this.reading === this.key;
    if (reading && !this.session.messages.length) times.push((this.lastRead ?? 0) + LOST_AFTER);
    if (this.shownState?.busy) times.push(Math.max(this.shownChangedAt ?? 0, this.quietReadAt ?? 0) + QUIET_EVERY);
    else if (this.shownState?.remote && !reading) times.push(Math.max(this.lastRead ?? 0, this.shownChangedAt ?? 0) + IDLE_REMOTE_EVERY);
    if (this.readStartedAt && this.session.messages.length) {
      for (const ms of [CHECK_AFTER, SILENT_AFTER]) if (this.readStartedAt + ms + 1 > now) times.push(this.readStartedAt + ms + 1);
    }
    return times;
  }

  /** The tool groups kept open in session `key`'s conversation, as session.open has them. */
  opened(key) {
    return Object.fromEntries((openedStore.get(key) ?? []).map(k => [k, true]));
  }

  /** Keeps which tool groups are open in session `key`'s conversation, so a reload opens them again. */
  keepOpened(key) {
    const open = Object.keys(this.session.open).filter(k => this.session.open[k]);
    openedStore.set(key, open.length ? open : null);
  }

  /** Shows another session: the one on screen kept, the new one restored (or started). */
  switchTo(t, key) {
    const now = Date.now();
    this.shownChangedAt = now;
    this.stash();
    this.key = key; this.lastId = ""; this.screenAskedAt = 0;
    this.watchToken = (this.watchToken ?? 0) + 1; this.watchedPath = ""; this.watchPending = false; this.readError = ""; this.readStartedAt = 0;
    this.watching?.cancel?.(); this.watching = null;
    const kept = key ? this.sessions.get(key) : null;
    if (kept) this.session = kept;
    else {
      const known = t ? paths.get(sessionOf(t)) : null;
      this.session = blankSession(known?.path ?? "", known?.hint ?? "");
      this.session.open = this.opened(key);
      this.session.note = !t ? `Select a ${supportedNames()} terminal to see it as a chat.`
        : !known?.path && justOpened(t.address) ? `Waiting for this ${t.label} conversation to start.`
        : `Opening this ${t.label} conversation…`;
    }
    const warmFresh = Boolean(kept && kept.path && t && !t.remote && t.status !== "working" && t.status !== "blocked" && now - (kept.readAt || 0) < WARM_FRESH_MS);
    this.needsFirstRead = Boolean(t) && !warmFresh;
  }

  /** The session on screen kept in memory, to show at once when it is selected again. */
  stash() {
    if (!this.key || !this.session.path) return;
    this.sessions.delete(this.key);
    this.sessions.set(this.key, this.session);
    this.trimSessions();
  }

  /** Down to SESSIONS_KEPT: sessions whose agent is gone go first, then the least recently shown. */
  trimSessions(live) {
    if (this.sessions.size <= SESSIONS_KEPT) return;
    if (live) for (const k of [...this.sessions.keys()]) if (this.sessions.size > SESSIONS_KEPT && !live.has(k) && k !== this.key) this.sessions.delete(k);
    while (this.sessions.size > SESSIONS_KEPT) this.sessions.delete(this.sessions.keys().next().value);
  }

  /** Reads the session on screen from where it last stopped. */
  read(cx) {
    const t = target();
    if (!t || chatKey(t) !== this.key) return;
    const key = this.key;
    if (this.reading === key) { this.dirty = true; return; }
    const token = this.readSeq = (this.readSeq ?? 0) + 1;
    this.reading = key; this.dirty = false; this.lastRead = Date.now();
    this.readStartedAt = Date.now(); this.readStaleFor = Date.now() - (this.session.readAt || 0);
    const mine = () => this.key === key && this.readSeq === token;
    let changed = false;
    this.host.wake?.(cx, this.readStartedAt + CHECK_AFTER + 1);
    cx.spawn(async cx => {
      try {
        const at = { path: this.session.path, hint: this.session.hint, offset: this.session.offset, peers: peersOf(t), leaf: this.session.leaf };
        let r = await runReader(t, at);
        if (!mine()) return;
        if (r.code === 0 && /^NEED\|screen/m.test(r.stdout) && Date.now() - (this.screenAskedAt ?? 0) > 15000) {
          this.screenAskedAt = Date.now();
          const shown = await readScreen(t, 40);
          if (!mine()) return;
          r = await runReader(t, { ...at, screen: shown != null ? shown.slice(-3000) : "" });
          if (!mine()) return;
        }
        if (r.code !== 0) throw new Error(r.stderr || `Reader exited ${r.code}`);
        const update = await parseReaderInSlices(r.stdout, () => cx.sleep(0));
        if (!mine()) return;
        const read = await preparedRead(this.session, update, t.status === "working", () => cx.sleep(0));
        if (!mine()) return;
        read.commit();
        this.merged(t);
        changed = read.changed || Boolean(this.readError);
        this.shareFacts(t, this.session);
        this.readError = "";
        if (!t.remote) this.watch(cx, this.session.path);
      } catch (e) {
        if (!mine()) return;
        changed = true;
        if (this.session.messages.length) this.readError = String(e?.message ?? e).split("\n")[0] || "no answer";
        else {
          this.session.note = t.remote ? `${t.machine} is slow to answer. Trying again…` : `Couldn't read this conversation yet. Trying again…`;
          this.dueReads.push({ key, at: Date.now() + RETRY_AFTER });
        }
      }
      finally {
        if (this.readSeq === token) {
          this.readStartedAt = 0;
          if (this.reading === key) {
            this.reading = null;
            if (this.dirty) this.read(cx);
            else if (!this.session.path && this.key === key) this.dueReads.push({ key, at: Date.now() + WAIT_EVERY });
          }
        }
        if (changed) cx.notify();
        this.host.wake?.(cx);
      }
    });
  }

  /** Whether a read of the session on screen started at `from` or later has ended. */
  readSince(from) {
    return this.lastRead >= from && !this.readStartedAt;
  }

  /** An update is on the session on screen: its log remembered for agent `t`, and the list kept at a new message. */
  merged(t) {
    this.session.readAt = Date.now();
    this.rememberPath(sessionOf(t), this.session.path, this.session.hint, this.session.meta?.cwd);
    const last = this.session.messages[this.session.messages.length - 1];
    const id = last ? `${this.session.messages.length}:${last.kind}:${last.text ?? last.calls.length}:${last.calls?.at(-1)?.o?.length ?? 0}` : "";
    if (id !== this.lastId) { this.lastId = id; if (this.host.list.following) this.host.list.follow(); }
  }

  /**
   * Reads again whenever the log's folder changes (agents on this computer). The watch is cancelled when another
   * session is shown; one herdr refuses leaves the session `unwatched`, read every QUIET_EVERY while it works as a
   * remote one is.
   */
  watch(cx, path) {
    if (!path || path === this.watchedPath) return;
    this.watchedPath = path;
    const token = this.watchToken = (this.watchToken ?? 0) + 1, key = this.key;
    const dir = path.replace(/[\\/][^\\/]*$/, "");
    this.watching?.cancel?.(); this.watching = null; this.watchPending = false;
    if (this.unwatched === key) this.unwatched = null;
    cx.spawn(async cx => {
      while (this.watchToken === token) {
        let changed;
        try { changed = await (this.watching = watchFolder(dir)); }
        catch { if (this.watchToken === token) { this.watching = null; this.unwatched = key; } return; }
        if (this.watchToken !== token) return;
        if (matchesWatch(path, changed) && !this.watchPending) {
          this.watchPending = true;
          cx.timer.after(WATCH_COALESCE_MS, cx => {
            if (this.watchToken !== token) return;
            this.watchPending = false;
            this.read(cx);
          });
        }
      }
    });
  }

  /**
   * Which log a session reads, kept across restarts (herdr's shared state), so it isn't searched for again; with the
   * folder the session runs in, where its log says.
   */
  rememberPath(id, path, hint, cwd) {
    if (!id || !path) return;
    paths.set(id, { path, hint: hint || "", ...(cwd ? { cwd } : {}) });
  }

  /**
   * Reads every other agent's session in the background (those on `machines`, or all), so switching to one shows it at
   * once, and its context and title are shared (shareFacts).
   */
  warm(cx, machines) {
    if (this.warming) {
      this.warmNext = machines && this.warmNext !== 'all' ? new Set([...(this.warmNext ?? []), ...machines]) : 'all';
      return;
    }
    this.warming = true;
    cx.spawn(async cx => {
      try {
        const all = agentTargets(), peers = [...all, ...subAgentTargets()], live = new Set(), groups = new Map();
        for (const t of all) {
          const key = chatKey(t);
          live.add(key);
          if (key === this.key || !t.pid || (machines && !machines.has(t.machine))) continue;
          const s = this.sessions.get(key);
          const known = s ? null : paths.get(sessionOf(t));
          const at = s ? { path: s.path, hint: s.hint, offset: s.offset, leaf: s.leaf } : { path: known?.path ?? "", hint: known?.hint ?? "", offset: 0, leaf: "" };
          at.peers = peersOf(t, peers);
          const group = groups.get(t.machine) ?? [];
          group.push({ key, t, at, s });
          groups.set(t.machine, group);
        }
        await Promise.all([...groups].map(async ([machine, list]) => {
          let outs;
          try { outs = await runReaders(machine, list.map(x => [x.t, x.at])); } catch { return; }
          for (const [i, x] of list.entries()) {
            if (outs[i] == null || x.key === this.key || this.sessions.get(x.key) !== x.s) continue;
            let r = await parseReaderInSlices(outs[i], () => cx.sleep(0));
            if (!r.path && r.need) r = await this.readByScreen(x, cx) ?? r;
            if (!r.path || x.key === this.key || this.sessions.get(x.key) !== x.s) continue;
            const s = x.s ?? { ...blankSession(x.at.path, x.at.hint), open: this.opened(x.key) };
            const read = await preparedRead(s, r, x.t.status === "working", () => cx.sleep(0));
            if (x.key === this.key || this.sessions.get(x.key) !== x.s) continue;
            read.commit();
            this.shareFacts(x.t, s);
            s.readAt = Date.now();
            if (!x.s) this.sessions.set(x.key, s);
            this.rememberPath(sessionOf(x.t), s.path, s.hint, s.meta?.cwd);
          }
        }));
        this.trimSessions(live);
      } finally {
        this.warming = false;
        const next = this.warmNext;
        this.warmNext = null;
        if (next) this.warm(cx, next === 'all' ? undefined : next);
      }
    });
  }

  /**
   * A background read the reader couldn't settle without the screen (several sessions could be the terminal's): the
   * terminal's screen read and the session read again with it, as the shown one is, at most every 15 s per terminal;
   * the update, or null.
   */
  async readByScreen(x, cx) {
    this.screensAskedAt ??= new Map();
    if (Date.now() - (this.screensAskedAt.get(x.key) ?? 0) < 15000) return null;
    this.screensAskedAt.set(x.key, Date.now());
    const shown = await readScreen(x.t, 40).catch(() => null);
    if (shown == null) return null;
    const out = await runReader(x.t, { ...x.at, screen: shown.slice(-3000) }).catch(() => null);
    return out?.code === 0 ? parseReaderInSlices(out.stdout, () => cx.sleep(0)) : null;
  }

  /** The row under the conversation while a read is slow: "checking", "silent" (no answer), or "". */
  readCue() {
    if (!this.session.messages.length) return "";
    const since = this.readStartedAt ? Date.now() - this.readStartedAt : 0;
    if (this.readError || since > SILENT_AFTER) return "silent";
    return since > CHECK_AFTER && this.readStaleFor > STALE_AFTER ? "checking" : "";
  }

  /** Retry on the "isn't answering" row: a new read, taking over from one that hangs. */
  retry(cx) {
    this.readError = ""; this.reading = null;
    this.read(cx);
    cx.notify();
  }
}
