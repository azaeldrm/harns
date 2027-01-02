import { foldActivity, CALL_SOURCE } from "./transcript.js";
import { hcFrom, hcNotice } from "./hc-notes.js";
import { runsWith } from "./runs-with.js";
import { COMPACTING_TEXT, compactText } from "./compact.js";

const LIVE_ACTIVITY = new WeakMap();

function callLabel(c) {
  if (c?.l) return String(c.l);
  const d = String(c?.d ?? "").trim();
  if (c?.k === "read") return d ? `Reading ${d}` : "Reading file";
  if (c?.k === "edit") return d ? `Editing ${d}` : "Editing file";
  if (c?.k === "shell") return d ? `Running ${d.slice(0, 60)}` : "Running command";
  if (c?.k === "search") return d ? `Searching ${d.slice(0, 60)}` : "Searching";
  if (c?.k === "web") return "Searching the web";
  if (c?.k === "agent") return d ? d.slice(0, 80) : "Running subagent";
  return d ? d.replace(/_/g, " ") : "";
}

/**
 * The current live step from the active turn's `messages` (newest pending tool call without output yet, else the
 * active checklist step from `update_steps`), or "" when the turn has no pending tool call. Memoized by `messages`
 * array reference because `applyRead()` creates a fresh array whenever anything shown changes.
 */
export function liveActivity(messages) {
  if (!Array.isArray(messages) || !messages.length) return "";
  if (LIVE_ACTIVITY.has(messages)) return LIVE_ACTIVITY.get(messages);
  let start = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if ((m?.kind === "message" && m.role === "user") || m?.kind === "compact") { start = i + 1; break; }
  }
  const last = start < messages.length ? messages[messages.length - 1] : null;
  let result = "";
  if (!(last?.kind === "message" && last.role === "assistant" && String(last.text ?? "").trim())) {
    const pending = [];
    let activeStep = "";
    for (let i = start; i < messages.length; i++) {
      const m = messages[i];
      if (m?.kind !== "tools") continue;
      for (const c of m.calls ?? []) {
        if (c?.k === "think") continue;
        if (c?.d === "update_steps") { activeStep = String(c.l ?? ""); continue; }
        if (c?.o === undefined) {
          const label = callLabel(c);
          if (label) pending.push(label);
        }
      }
    }
    if (pending.length > 1) result = `${pending[0]} (+${pending.length - 1})`;
    else if (pending.length === 1) result = pending[0];
    else result = activeStep;
  }
  LIVE_ACTIVITY.set(messages, result);
  return result;
}

/**
 * The chat's working status line: compaction takes priority, then the harness's live step. Harnesses whose terminal
 * status message holds the conversation title (`harness.activity === "log"`) derive their live step from `messages`
 * (in-flight tool calls / checklist steps) instead, falling back to "Working…".
 * @param {{ reported?: string, meta?: { activity?: string, title?: string } | null, messages?: any[] | null, harness?: { activity?: string } | null, working?: boolean, compacting?: boolean }} opts
 */
export function workingLine({ reported = "", meta = null, messages = null, harness = null, working = false, compacting = false }) {
  if (compacting) return COMPACTING_TEXT;
  if (!working) return undefined;
  const fromLog = String(meta?.activity ?? "").trim() || liveActivity(messages);
  const fromTerm = String(reported ?? "").trim();
  const title = String(meta?.title ?? "").trim();
  const raw = harness?.activity === "log"
    ? fromLog
    : (fromTerm && fromTerm !== title ? fromTerm : fromLog || fromTerm);
  return raw ? `${raw}…`.replace(/……$/, "…").replace(/\.\.\.…$/, "…") : "Working…";
}

/** A session's state before anything is read. */
export function blankSession(path = "", hint = "") {
  return { raw: [], calls: new Map(), offset: 0, leaf: "", path, hint, messages: [], clipped: false, note: "", open: {}, readAt: 0, meta: {} };
}

/** The reader's output as one update: its tags, and the entries it read, in order. */
export function parseReader(stdout) {
  const r = blankUpdate();
  for (let at = 0; at <= stdout.length; ) at = parseLine(r, stdout, at);
  return r;
}

/** parseReader in slices of about `sliceMs`, with `pause()` between them, so herdr doesn't stop a long read. */
export async function parseReaderInSlices(stdout, pause, sliceMs = 15) {
  const r = blankUpdate();
  let since = Date.now();
  for (let at = 0; at <= stdout.length; ) {
    at = parseLine(r, stdout, at);
    if (Date.now() - since > sliceMs) { await pause(); since = Date.now(); }
  }
  return r;
}

function blankUpdate() {
  return { path: null, hint: null, note: "", offset: null, leaf: null, reset: false, need: false, meta: null, added: [] };
}

/** Reads the line of `stdout` starting at `at` into `r`; returns where the next line starts. */
function parseLine(r, stdout, at) {
  let end = stdout.indexOf("\n", at);
  if (end < 0) end = stdout.length;
  const line = stdout.charCodeAt(end - 1) === 13 ? stdout.slice(at, end - 1) : stdout.slice(at, end);
  parseTagged(r, line);
  return end + 1;
}

/** One tagged line of the reader's output (PATH, NOTE, M, C, O, …) into `r`. */
function parseTagged(r, line) {
  const bar = line.indexOf("|"), tag = bar < 0 ? line : line.slice(0, bar), rest = line.slice(bar + 1);
  if (tag === "PATH") r.path = decodeURIComponent(rest);
  else if (tag === "HINT") r.hint = decodeURIComponent(rest);
  else if (tag === "NOTE") r.note = decodeURIComponent(rest);
  else if (tag === "OFFSET") r.offset = Number(rest) || 0;
  else if (tag === "LEAF") r.leaf = decodeURIComponent(rest);
  else if (tag === "META") { try { r.meta = JSON.parse(decodeURIComponent(rest)); } catch {} }
  else if (tag === "RESET") r.reset = true;
  else if (tag === "NEED") r.need = true;
  else if (tag === "S") r.added.push({ kind: "tick", ...JSON.parse(decodeURIComponent(rest)) });
  else if (tag === "R") r.added.push({ kind: "reasoning", text: decodeURIComponent(rest) });
  else if (tag === "C") {
    const [id, json] = rest.split("|");
    r.added.push({ kind: "call", id: decodeURIComponent(id), call: JSON.parse(decodeURIComponent(json)) });
  } else if (tag === "O") {
    const [id, ...text] = rest.split("|");
    r.added.push({ kind: "out", id: decodeURIComponent(id), text: decodeURIComponent(text.join("|")) });
  } else if (tag === "E") {
    const [kind, json = "{}"] = rest.split("|");
    try {
      const k = decodeURIComponent(kind), data = JSON.parse(decodeURIComponent(json));
      r.added.push(k === "compact" ? { kind: "compact", ...data, text: compactText(data) } : { kind: k, ...data });
    } catch {}
  } else if (tag === "M") {
    const [role, phase, text = "", images] = rest.split("|");
    const m = { kind: "message", role, phase, text: decodeURIComponent(text) };
    if (images) m.images = JSON.parse(decodeURIComponent(images));
    r.added.push(classified(m));
  }
}

/**
 * What hc typed rather than the person, told apart (hc-notes.js): hc's notice (a terminal exited, is blocked) as a row
 * of its own; a message another agent sent with its sender. Applied as entries arrive, whether read now or kept from
 * before (a cached transcript saved before this existed reads the same); anything else as it is.
 */
export function classified(e) {
  if (e?.kind !== "message" || e.role !== "user" || e.from) return e;
  const notice = hcNotice(e.text);
  if (notice) return { kind: "notice", text: notice.text, terminal: notice.terminal };
  const sent = hcFrom(e.text);
  return sent ? { ...e, text: sent.text, from: sent.from } : e;
}

/**
 * Applies the reader's update `r` to session `s`: new entries added, rows rebuilt, note set. Returns whether anything
 * shown changed: an update with nothing new keeps `s.messages` (the same array), so the view needn't redraw or rebuild
 * rows. An answer that only asks for the screen (several sessions could be the terminal's) leaves a session already found
 * as it is, until one that's sure.
 */
export function applyRead(s, r) {
  if (r.need && !r.path && s.path) return false;
  const note = s.note;
  if (r.hint != null) s.hint = r.hint;
  if (r.offset != null) s.offset = r.offset;
  if (r.leaf != null) s.leaf = r.leaf;
  const path = r.path ?? s.path;
  const changed = Boolean(r.reset) || path !== s.path || r.added.length > 0;
  const hasCompact = r.added.some(e => e.kind === "compact");
  const touchMeta = Boolean(r.reset || path !== s.path || r.meta || hasCompact);
  const meta = touchMeta ? JSON.stringify(s.meta ?? {}) : null;
  if (r.reset || path !== s.path) { s.raw = []; s.calls = new Map(); s.meta = {}; }
  if (r.meta) s.meta = { ...(s.meta ?? {}), ...r.meta };
  if (r.meta?.compacting === false || hasCompact) delete s.meta.compacting;
  s.path = path;
  for (const e of r.added) {
    if (e.kind === "call") { s.raw.push(e); if (e.id) s.calls.set(e.id, e.call); }
    else if (e.kind === "out") { const c = s.calls.get(e.id); if (c) c.o = e.text; }
    else s.raw.push(classified(e));
  }
  if (s.raw.length > 1200) {
    s.raw = s.raw.slice(-1000);
    if (s.calls.size) {
      const kept = new Set();
      for (const e of s.raw) if (e.kind === "call" && e.id) kept.add(e.id);
      for (const id of s.calls.keys()) if (!kept.has(id)) s.calls.delete(id);
    }
  }
  if (changed) s.messages = shapeRows(s.raw);
  if (r.note || r.reset) {
    s.clipped = r.note.startsWith("Showing the recent part");
    s.note = s.clipped ? "" : r.note;
  } else if (s.note && s.messages.length) s.note = "";
  return changed || s.note !== note || (touchMeta && JSON.stringify(s.meta ?? {}) !== meta);
}

/** The session's entries as rows: each run of tool calls one "tools" row, then activity folded. */
function shapeRows(raw) {
  const shaped = [], turn = new TurnClock();
  for (const e of raw) {
    if (e.kind === "tick") { turn.tick(e); continue; }
    if ((e.kind === "message" && e.role === "user") || e.kind === "compact") turn.end(shaped);
    if (e.kind !== "call") { shaped.push(e); continue; }
    const last = shaped[shaped.length - 1];
    const copy = { ...e.call };
    CALL_SOURCE.set(copy, e.call);
    if (last?.kind === "tools") last.calls.push(copy); else shaped.push({ kind: "tools", calls: [copy] });
  }
  turn.end(shaped);
  return foldActivity(shaped);
}

/**
 * A turn's numbers from the reader's ticks (each log line's time): how long it took, from the prompt to the reply's
 * last line; its output tokens (each reply counted once, by id); and tokens per second over the model's own time (each
 * reply's lines since the log line before it, so tool time is left out). end() adds them as a "stats" row at the turn's
 * end.
 */
export class TurnClock {
  constructor() { this.prev = null; this.reset(); }
  reset() { this.start = null; this.last = null; this.replies = new Map(); }
  tick(e) {
    if (e.p) this.start = e.at;
    if (e.id) {
      const r = this.replies.get(e.id);
      if (r) { r.to = e.at; r.out = Math.max(r.out, e.out ?? 0); }
      else this.replies.set(e.id, { from: this.prev ?? e.at, to: e.at, out: e.out ?? 0 });
      this.last = e.at;
    }
    this.prev = e.at;
  }
  end(rows) {
    const replies = [...this.replies.values()], out = replies.reduce((n, r) => n + r.out, 0);
    const spent = replies.reduce((n, r) => n + Math.max(0, r.to - r.from), 0);
    if (replies.length) rows.push({
      kind: "stats", text: "",
      secs: this.start != null && this.last != null ? Math.max(0, this.last - this.start) : null,
      out, tps: out && spent > 0.5 ? out / spent : null,
    });
    this.reset();
  }
}

const REMOTE_TAIL_MB = 6;
const REMOTE_ENTRIES = 150;

/**
 * The ids of the sessions a harness reports in hc's terminal `term`, as readerArgs' `recorded`: only for one whose status
 * records are keyed by session (`recordsSessions`); others key theirs by job, as background shells.
 */
export function recordedSessions(term, harness) {
  if (!harness?.recordsSessions) return [];
  return Object.entries(term?.records ?? {}).filter(([, r]) => r?.app === harness.id).map(([id]) => id);
}

/** The reader's arguments for a terminal, from where its session was last read. */
export function readerArgs(t, at) {
  const args = ["--app", t.harness.reader, "--label", t.label, "--pid", String(t.pid), "--created", String(t.created), "--offset", String(at.offset || 0)];
  if (at.screen != null) args.push("--screen", at.screen);
  if (at.peers) args.push("--peers", String(at.peers));
  if (t.recorded?.length) args.push("--recorded", t.recorded.join(","));
  if (t.cwd) args.push("--cwd", t.cwd);
  if (at.path) args.push("--known", at.path);
  if (at.hint) args.push("--hint", at.hint);
  if (at.leaf) args.push("--leaf", at.leaf);
  if (t.remote) args.push("--tail", String(REMOTE_TAIL_MB), "--entries", String(REMOTE_ENTRIES));
  if (at.brief) args.push("--brief");
  return args;
}

/**
 * Each agent's context used, in percent, by address: from brief reads of their sessions (readerArgs with `brief`, run
 * as one batchProgram, `outs` in the order of `targets`, each { address, harness }), the tokens its log's newest reply
 * read of the model's window (runsWith). For the machine tree's bars; an agent whose log doesn't say is left out.
 * @returns {Record<string, number>}
 */
export function contextShares(outs, targets) {
  const shares = {};
  targets.forEach((t, i) => {
    if (outs?.[i] == null) return;
    const share = runsWith(parseReader(outs[i]).meta, t.harness ?? {}).context?.share;
    if (share != null) shares[t.address] = share;
  });
  return shares;
}

const SPLIT = "--herdr-chat-session--";

/**
 * A Python expression for the reader's code, carried whole in the command: for machines that don't have the mod's
 * files.
 */
export function embeddedReader(readerBase64) {
  return `compile(__import__('base64').b64decode('${readerBase64}'),'read_session.py','exec')`;
}

const MODE_FILTER = {
  all: "",
  poll: " if f!='skills.py' and not f.endswith('_daemon.py')",
  skills: " if not f.endswith('_daemon.py')",
  daemon: " if f in('common.py','main.py') or f.endswith('_daemon.py')",
};

/** The subset of reader manifest files needed for `mode`: `"all"`, `"poll"`, `"skills"`, or `"daemon"`. */
export function readerFiles(order, mode = "poll") {
  if (mode === "all") return [...order];
  if (mode === "poll") return order.filter(f => f !== "skills.py" && !f.endsWith("_daemon.py"));
  if (mode === "skills") return order.filter(f => !f.endsWith("_daemon.py"));
  if (mode === "daemon") return order.filter(f => f === "common.py" || f.endsWith("_daemon.py") || f === "main.py");
  throw new Error(`unknown reader mode: ${mode}`);
}

/** A Python expression for the reader's source, joined from readers/ in manifest order for `mode`. */
function folderSource(folderBase64, mode = "all") {
  if (!Object.hasOwn(MODE_FILTER, mode)) throw new Error(`unknown reader mode: ${mode}`);
  return `(lambda d:'\\n'.join(open(d+'/'+f,encoding='utf-8').read() for f in __import__('json').load(open(d+'/manifest.json'))${MODE_FILTER[mode]}))(__import__('base64').b64decode('${folderBase64}').decode('utf-8'))`;
}

/**
 * A Python expression for the reader's code, loaded from readers/: short enough for Windows' 32767-character command
 * line, which the whole reader isn't.
 */
export function readerFromFolder(folderBase64, mode = "all") {
  return `compile(${folderSource(folderBase64, mode)},'read_session.py','exec')`;
}

/**
 * A Python expression for a cached single-file local reader loaded through SourceFileLoader so Python compiles it once
 * into __pycache__/*.pyc and reuses the bytecode across polls.
 */
export function readerFromFile(fileBase64, modName = "read_session") {
  return `__import__('importlib.machinery',fromlist=['SourceFileLoader']).SourceFileLoader('${modName}',__import__('base64').b64decode('${fileBase64}').decode('utf-8')).get_code('${modName}')`;
}

/**
 * A `python3 -c` program that prints the reader's source for `mode`, compressed, for compressedReader. With Python
 * 3.9+ it strips docstrings and comments and reduces block indentation, leaving multiline tokens intact. If the result
 * doesn't compile it sends the original source.
 */
export function compressProgram(folderBase64, mode = "poll") {
  return [
    "import ast,base64,io,tokenize,zlib",
    `s=${folderSource(folderBase64, mode)}`,
    "try:",
    " t=ast.parse(s)",
    " for n in ast.walk(t):",
    "  b=getattr(n,'body',None)",
    "  if isinstance(b,list) and b and isinstance(b[0],ast.Expr) and isinstance(getattr(b[0].value,'value',None),str):",
    "   if len(b)>1: b.pop(0)",
    "   else: b[0]=ast.Pass()",
    " u=ast.unparse(t)",
    " out=[]; pr=1; pc=0; pt=0",
    " for tt,ts,(sr,sc),(er,ec),_ in tokenize.generate_tokens(io.StringIO(u).readline):",
    "  if tt in (tokenize.ENCODING,tokenize.ENDMARKER,tokenize.INDENT,tokenize.DEDENT,tokenize.NL): continue",
    "  if sr>pr:",
    "   if sc: out.append(' '*(sc//4))",
    "  elif sc>pc and ((tt!=tokenize.OP and pt!=tokenize.OP) or (tt==tokenize.OP and pt==tokenize.OP and ts in ('-','+','~'))):",
    "   out.append(' ')",
    "  out.append(ts); pr=er; pc=ec; pt=tt",
    " u=''.join(out);compile(u,'read_session.py','exec');s=u",
    "except Exception: pass",
    "print('85:' + base64.b85encode(zlib.compress(s.encode('utf-8'),9)).decode())",
  ].join("\n");
}

/**
 * A Python expression for the reader's code, compressed in the command: how Windows, with its short command line, sends
 * it to other machines. Accepts `85:`-prefixed base85 (compressProgram) or plain base64 (the bundled reader).
 */
export function compressedReader(payload) {
  if (payload.startsWith("85:")) {
    return `compile(__import__('zlib').decompress(__import__('base64').b85decode('${payload.slice(3)}')),'read_session.py','exec')`;
  }
  return `compile(__import__('zlib').decompress(__import__('base64').b64decode('${payload}')),'read_session.py','exec')`;
}

/** A `python3 -c` program that runs the reader once, with the arguments that follow it. */
export function readerProgram(code) {
  return `import sys;sys.argv[0]='read_session';exec(${code})`;
}

/**
 * The argument lists for batchProgram split into runs, in order, each `encode`d in at most `room` characters (what the
 * command line leaves), so one that doesn't fit doesn't stop the others; a list too long on its own gets its own run.
 */
export function batchRuns(lists, room, encode) {
  const runs = [];
  for (const list of lists) {
    const run = runs.at(-1);
    if (run && encode(JSON.stringify([...run, list])).length <= room) run.push(list);
    else runs.push([list]);
  }
  return runs;
}

/** A `python3 -c` program that runs the reader once per argument list, in one process for all of a machine's agents. */
export function batchProgram(code) {
  return [
    "import base64,io,json,sys",
    `code=${code}`,
    "for argv in json.loads(base64.b64decode(sys.argv[1]).decode('utf-8')):",
    "  buf=io.StringIO(); real=sys.stdout; sys.stdout=buf",
    "  try:",
    "    sys.argv=['read_session']+argv; exec(code,{'__name__':'read_session'})",
    "  except SystemExit: pass",
    "  except Exception as e: buf=io.StringIO(); buf.write('ERROR|'+repr(e)+'\\n')",
    "  finally: sys.stdout=real",
    `  sys.stdout.write(${JSON.stringify(SPLIT)}+'\\n'+buf.getvalue())`,
  ].join("\n");
}

/**
 * A batch run's output, split into each session's own (in the order they were asked for). Found with indexOf: herdr
 * stops a script that runs long, which a regular expression over every session's text does.
 */
export function splitBatch(stdout) {
  const outs = [], text = `\n${stdout}`, mark = `\n${SPLIT}`;
  let from = -1;
  for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + 1)) {
    let end = at + mark.length;
    if (text[end] === "\r") end++;
    if (text[end] !== "\n") continue;
    if (from >= 0) outs.push(text.slice(from, at + 1));
    from = end + 1;
  }
  if (from >= 0) outs.push(text.slice(from));
  return outs;
}
