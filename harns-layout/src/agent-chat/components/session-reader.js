import { appHome, watchFolder, shared, setShared } from "herdr";
import { readFile } from "fs/promises";
import { sessionOf, chatKey } from "../common.js";
import { base64Utf8, onWindows, python } from "../platform.js";
import { target, agentTargets, subAgentTargets, readScreen } from "../terminal.js";
import { supportedNames } from "../harnesses/index.js";
import { justOpened } from "../opened.js";
import { Kept } from "../kept.js";
import { openedStore } from "../draft.js";
import { blankSession, parseReaderInSlices, applyRead, readerArgs, embeddedReader, readerFromFolder, compressProgram, compressedReader, readerProgram, batchProgram, splitBatch } from "../model/session.js";
import { menuArgs } from "../model/skills.js";
import { runsWith } from "../model/runs-with.js";

const SESSIONS_KEPT = 32;
const READ_AFTER = [1000, 4000];
const QUIET_EVERY = 1500;
const WAIT_EVERY = 3000;
const RETRY_AFTER = 5000;
const STALE_AFTER = 3000, CHECK_AFTER = 300, SILENT_AFTER = 5000;
const paths = new Kept("paths", 200);

let readerBase64 = null;
/**
 * The session reader as one script: readers/*.py joined in manifest order, so another machine runs it from one `python3
 * -c`.
 */
async function readerSource() {
  if (!readerBase64) {
    const dir = `${appHome()}/mods/agent-chat/readers`;
    const order = JSON.parse(await readFile(`${dir}/manifest.json`, "utf8"));
    readerBase64 = base64Utf8((await Promise.all(order.map(f => readFile(`${dir}/${f}`, "utf8")))).join("\n"));
  }
  return readerBase64;
}

let readerCompressed = null;
/** The reader's source compressed by this computer's Python, once; null when that can't run. */
async function compressedSource(folder) {
  if (!readerCompressed) {
    const r = await python(["-c", compressProgram(folder)]).catch(() => null);
    if (r?.code === 0 && r.stdout.trim()) readerCompressed = r.stdout.trim();
  }
  return readerCompressed;
}

/**
 * The reader for a Python run on `machine`. Windows' command line can't carry it whole: this computer reads the mod's
 * folder, and other machines get it compressed.
 */
async function readerCode(machine) {
  if (!onWindows()) return embeddedReader(await readerSource());
  const folder = base64Utf8(`${appHome()}/mods/agent-chat/readers`);
  if (!machine) return readerFromFolder(folder);
  const compressed = await compressedSource(folder);
  return compressed ? compressedReader(compressed) : embeddedReader(await readerSource());
}

const NO_PYTHON = { code: 0, stdout: `NOTE|${encodeURIComponent("Reading conversations on Windows needs Python 3 (python.org, or the py launcher).")}\n`, stderr: "" };

async function runReader(t, at) {
  const boot = readerProgram(await readerCode(t.machine));
  return (await python(["-c", boot, ...readerArgs(t, at)], t.machine ? { on: t.machine } : undefined)) ?? NO_PYTHON;
}

/** One request to the agent's daemon on its machine, through the reader: its answer, or { error }. */
export async function askDaemon(t, request) {
  const boot = readerProgram(await readerCode(t.machine));
  const r = await python(["-c", boot, "--app", t.harness.reader, "--daemon", JSON.stringify(request)], t.machine ? { on: t.machine } : undefined).catch(e => ({ code: 1, stdout: "", stderr: String(e) }));
  const line = (r?.stdout ?? "").split(/\r?\n/).find(l => l.startsWith("DAEMON|"));
  if (!line) return { error: (r?.stderr || "no answer").trim().split("\n").at(-1) };
  try { return JSON.parse(decodeURIComponent(line.slice(7))); } catch { return { error: "an answer in an unknown form" }; }
}

/** The reader's list of an agent's skills and the commands added to its harness, run on the agent's machine. */
export async function readSkills(t, path) {
  const boot = readerProgram(await readerCode(t.machine));
  const args = ["--app", t.harness.reader, "--pid", String(t.pid), ...menuArgs(t.harness)];
  if (t.cwd) args.push("--cwd", t.cwd);
  if (path) args.push("--known", path);
  return python(["-c", boot, ...args], t.machine ? { on: t.machine } : undefined);
}

/** How long one machine's background batch may take, in ms: a busy machine's sessions outlast exec's 30 s default. */
const BATCH_TIMEOUT = 180000;

/** The longest command line Windows runs (32,767 characters), less room for the command's own words. */
const COMMAND_ROOM = 32000;

/**
 * Reads several sessions on one machine (null: this one) in Python runs of as many as fit one command line (Windows':
 * the reader rides in it, so a busy machine's sessions take several runs); each one's output, or null if a run fails.
 */
async function runReaders(machine, list) {
  const program = batchProgram(await readerCode(machine));
  const args = list.map(([t, at]) => readerArgs(t, at));
  const room = onWindows() ? COMMAND_ROOM - program.length : Infinity;
  const runs = [[]];
  for (const a of args) {
    const run = runs.at(-1);
    if (run.length && base64Utf8(JSON.stringify([...run, a])).length > room) runs.push([a]);
    else run.push(a);
  }
  const outs = [];
  for (const run of runs) {
    const r = await python(["-c", program, base64Utf8(JSON.stringify(run))], machine ? { on: machine, timeout: BATCH_TIMEOUT } : { timeout: BATCH_TIMEOUT });
    if (r?.code !== 0) return null;
    outs.push(...splitBatch(r.stdout));
  }
  return outs;
}

/** Other agents of the same program on the same machine (the reader tells sessions apart by them). */
function peersOf(t, all = agentTargets()) {
  return all.filter(a => a.app === t.app && a.address !== t.address && a.machine === t.machine).length;
}

export class SessionReader {
  /**
   * The shown conversation and the others kept in memory: read from the agents' logs, here and on other machines, and
   * kept fresh. `host` is the view: its `card` (to read a question when the agent changes) and `list` (to follow new
   * messages).
   */
  constructor(host) {
    this.host = host;
    this.session = blankSession();
    this.session.note = "Loading conversation…";
    this.key = ""; this.lastRead = 0; this.sessions = new Map();
    this.facts = null; this.dueReads = [];
  }

  /**
   * Shares a session's context used (its log's newest reply's tokens of the model's window, runsWith) in shared
   * `herdr-chat.context`, by the agent's address, as { percent, updatedAt }: the chat reads every agent's session, so
   * the sidebar's context bars need nothing installed on the machines. The reader keeps the whole set itself and
   * writes it when a value changes, so readings shared in quick succession don't overwrite one another.
   */
  shareContext(t, s) {
    const share = runsWith(s.meta, t.harness).context?.share;
    this.contexts ??= { ...(shared("herdr-chat.context") ?? {}) };
    const held = this.contexts[t.address];
    if (share == null ? !held : held?.percent === share) return;
    if (share == null) delete this.contexts[t.address];
    else this.contexts[t.address] = { percent: share, updatedAt: Date.now() / 1000 };
    setShared("herdr-chat.context", { ...this.contexts });
  }

  /** Reads what changed in herdr's agent list since the last look: the session on screen, others in the background. */
  noticeAgents(cx) {
    const all = agentTargets();
    const now = new Map(all.map(t => [chatKey(t), `${t.status}|${t.activity}|${t.turn}|${t.statusMs}`]));
    const first = !this.facts;
    const at = Date.now();
    for (const t of all) {
      const key = chatKey(t);
      if (!first && this.facts.get(key) === now.get(key)) continue;
      if (key === this.key) {
        this.shownChangedAt = at;
        if (!first) { this.read(cx); this.host.card.read(cx, t); }
        for (const ms of READ_AFTER) this.dueReads.push({ key, at: at + ms });
      } else if (!first) {
        for (const ms of READ_AFTER) this.dueReads.push({ machine: t.machine, at: at + ms });
      }
    }
    this.facts = now;
    if (first) { this.warm(cx); return; }
    const shown = all.find(t => chatKey(t) === this.key);
    if ((shown?.status === "working" || shown?.status === "blocked") && at - Math.max(this.shownChangedAt ?? 0, this.quietReadAt ?? 0) >= QUIET_EVERY) {
      this.quietReadAt = at;
      if (shown.remote && shown.status === "working") this.read(cx);
      this.host.card.read(cx, shown);
    }
    const ready = this.dueReads.filter(d => d.at <= at);
    if (!ready.length) return;
    this.dueReads = this.dueReads.filter(d => d.at > at);
    if (ready.some(d => d.key !== undefined && d.key === this.key)) this.read(cx);
    const machines = new Set(ready.filter(d => d.key === undefined).map(d => d.machine));
    if (machines.size) this.warm(cx, machines);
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
    this.shownChangedAt = Date.now();
    this.stash();
    this.key = key; this.lastId = ""; this.screenAskedAt = 0;
    this.watchToken = (this.watchToken ?? 0) + 1; this.watchedPath = ""; this.readError = ""; this.readStartedAt = 0;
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
    this.needsFirstRead = Boolean(t);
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
    let changed = true;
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
        changed = this.merge(update, t) || Boolean(this.readError);
        this.shareContext(t, this.session);
        this.readError = "";
        if (!t.remote) this.watch(cx, this.session.path);
      } catch (e) {
        if (!mine()) return;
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
      }
    });
  }

  /**
   * Applies the reader's update to the session on screen and remembers its log, for the agent it was read from. Whether
   * anything shown changed.
   */
  merge(update, t) {
    const changed = applyRead(this.session, update);
    this.session.readAt = Date.now();
    this.rememberPath(sessionOf(t), this.session.path, this.session.hint, this.session.meta?.cwd);
    const last = this.session.messages[this.session.messages.length - 1];
    const id = last ? `${this.session.messages.length}:${last.kind}:${last.text ?? last.calls.length}:${last.calls?.at(-1)?.o?.length ?? 0}` : "";
    if (id !== this.lastId) { this.lastId = id; if (this.host.list.following) this.host.list.follow(); }
    return changed;
  }

  /** Reads again whenever the log's folder changes (agents on this computer). */
  watch(cx, path) {
    if (!path || path === this.watchedPath) return;
    this.watchedPath = path;
    const token = this.watchToken = (this.watchToken ?? 0) + 1;
    const dir = path.replace(/[\\/][^\\/]*$/, "");
    cx.spawn(async cx => {
      while (this.watchToken === token) {
        let changed;
        try { changed = await watchFolder(dir); } catch { return; }
        if (this.watchToken !== token) return;
        if (changed.some(p => /\.jsonl$/i.test(p))) this.read(cx);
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
   * once, and its sub-agents' too, so each one's context is shared (shareContext).
   */
  warm(cx, machines) {
    if (this.warming) {
      this.warmNext = machines && this.warmNext !== 'all' ? new Set([...(this.warmNext ?? []), ...machines]) : 'all';
      return;
    }
    this.warming = true;
    cx.spawn(async cx => {
      try {
        const all = [...agentTargets(), ...subAgentTargets()], live = new Set(), groups = new Map();
        for (const t of all) {
          const key = chatKey(t);
          live.add(key);
          if (key === this.key || !t.pid || (machines && !machines.has(t.machine))) continue;
          const s = this.sessions.get(key);
          const known = s ? null : paths.get(sessionOf(t));
          const at = s ? { path: s.path, hint: s.hint, offset: s.offset, leaf: s.leaf } : { path: known?.path ?? "", hint: known?.hint ?? "", offset: 0, leaf: "" };
          at.peers = peersOf(t, all);
          const group = groups.get(t.machine) ?? [];
          group.push({ key, t, at, s });
          groups.set(t.machine, group);
        }
        await Promise.all([...groups].map(async ([machine, list]) => {
          let outs;
          try { outs = await runReaders(machine, list.map(x => [x.t, x.at])); } catch { return; }
          if (!outs) return;
          for (const [i, x] of list.entries()) {
            if (outs[i] == null || x.key === this.key || this.sessions.get(x.key) !== x.s) continue;
            let r = await parseReaderInSlices(outs[i], () => cx.sleep(0));
            if (!r.path && r.need) r = await this.readByScreen(x, cx) ?? r;
            if (!r.path || x.key === this.key || this.sessions.get(x.key) !== x.s) continue;
            const s = x.s ?? { ...blankSession(x.at.path, x.at.hint), open: this.opened(x.key) };
            applyRead(s, r);
            this.shareContext(x.t, s);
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
