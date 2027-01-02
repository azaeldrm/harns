/**
 * Reads, on one machine, the tokens every harness spent over the last days, from the logs they keep: Claude Code's
 * projects (each reply's usage, once per message and request), Codex's sessions (the growth of each log's running
 * total), OpenCode's database, Pi's sessions, Hermes's databases (each session's per-model totals, counted when last
 * used: Hermes keeps no per-call numbers; names it sent to one server that serves a single model, itself one of those
 * names, count as that model, so an alias it once used and the real name are one) and agy's (Antigravity CLI's) conversation logs (each reply step's tokens). Prints `{harness: {slot: [fresh, cached, {model: fresh}]}}`, slots as epoch seconds
 * at the start of each quarter hour, so the app can split them into days wherever it runs, half-hour time zones too.
 * Fresh is input, output and cache writes; cached is what was read from the cache. A
 * file read once is kept in ~/.cache/harns/token-usage.json with its size and time, so a later run reads only the
 * logs that changed.
 */
export const TOKEN_PROBE = String.raw`
import glob, json, os, re, sqlite3, subprocess, sys, time, urllib.request
from urllib.parse import quote
from datetime import datetime
DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 14
HOME = os.path.expanduser("~")
SINCE = time.time() - (DAYS + 1) * 86400
CACHE = os.path.join(HOME, ".cache", "harns", "token-usage.json")
def hour(ts):
    try:
        s = ts if isinstance(ts, (int, float)) else datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except ValueError: return None
    if s > 1e11: s /= 1000
    return int(s // 900 * 900)
def num(v):
    try: return int(v or 0)
    except (TypeError, ValueError): return 0
def lines(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f: yield line
def claude(path):
    out = {}
    for line in lines(path):
        if '"usage"' not in line: continue
        try: e = json.loads(line)
        except ValueError: continue
        m = e.get("message") if isinstance(e, dict) else None
        u = m.get("usage") if isinstance(m, dict) else None
        h = hour(e.get("timestamp")) if isinstance(u, dict) else None
        if h is None: continue
        key = "%s|%s" % (m.get("id"), e.get("requestId"))
        out[key] = [h, num(u.get("input_tokens")) + num(u.get("output_tokens")) + num(u.get("cache_creation_input_tokens")), num(u.get("cache_read_input_tokens")), m.get("model")]
    return out
def codex(path):
    out, last, model = {}, None, None
    for line in lines(path):
        if '"turn_context"' in line:
            try: model = ((json.loads(line).get("payload") or {}).get("model")) or model
            except (ValueError, AttributeError): pass
            continue
        if '"token_count"' not in line: continue
        try: e = json.loads(line)
        except ValueError: continue
        t = ((e.get("payload") or {}).get("info") or {}).get("total_token_usage")
        h = hour(e.get("timestamp")) if isinstance(t, dict) else None
        if h is None: continue
        now = (num(t.get("input_tokens")) - num(t.get("cached_input_tokens")) + num(t.get("output_tokens")), num(t.get("cached_input_tokens")))
        was = last or (0, 0)
        if now[0] >= was[0] and now[1] >= was[1] and now != was:
            slot = out.setdefault(str(h), [0, 0, {}]); slot[0] += now[0] - was[0]; slot[1] += now[1] - was[1]
            slot[2][model or "?"] = slot[2].get(model or "?", 0) + now[0] - was[0]
        last = now
    return out
def pi(path):
    out = {}
    for line in lines(path):
        if '"usage"' not in line or '"assistant"' not in line: continue
        try: e = json.loads(line)
        except ValueError: continue
        m = e.get("message") if isinstance(e, dict) else None
        u = m.get("usage") if isinstance(m, dict) else None
        h = hour(e.get("timestamp") or m.get("timestamp")) if isinstance(u, dict) else None
        if h is None: continue
        key = str(e.get("id") or m.get("responseId") or h)
        out[key] = [h, num(u.get("input")) + num(u.get("output")) + num(u.get("cacheWrite")), num(u.get("cacheRead")), m.get("model")]
    return out
def agy(path):
    out = {}
    for line in lines(path):
        if '"PLANNER_RESPONSE"' not in line: continue
        try: e = json.loads(line)
        except ValueError: continue
        h = hour(e.get("created_at")) if isinstance(e, dict) else None
        if h is None: continue
        out[str(e.get("step_index"))] = [h, num(e.get("input_tokens")) + num(e.get("output_tokens")), num(e.get("cache_read_tokens")), e.get("model") or e.get("model_name")]
    return out
def opencode():
    base = os.environ.get("XDG_DATA_HOME") or os.path.join(HOME, ".local", "share")
    db = os.path.join(base, "opencode", "opencode.db")
    out = {}
    if not os.path.exists(db): return out
    try:
        con = sqlite3.connect("file:" + quote(db.replace("\\", "/"), safe="/:") + "?mode=ro", uri=True, timeout=2)
        tables = {r[0] for r in con.execute("select name from sqlite_master where type='table'")}
        if "session_message" in tables:
            rows = [(c, d, True) for c, d in con.execute("select time_created, data from session_message where type='assistant' and time_created >= ?", (int(SINCE * 1000),)).fetchall()]
        elif "message" in tables:
            rows = [(c, d, False) for c, d in con.execute("select time_created, data from message where time_created >= ?", (int(SINCE * 1000),)).fetchall()]
        else:
            return out
    except sqlite3.Error: return out
    for created, data, v2 in rows:
        try: d = json.loads(data)
        except (TypeError, ValueError): continue
        if not isinstance(d, dict) or (not v2 and d.get("role") != "assistant"): continue
        tok = d.get("tokens") or {}; cache = tok.get("cache") or {}
        h = hour(created)
        if h is None: continue
        slot = out.setdefault(str(h), [0, 0, {}])
        fresh = num(tok.get("input")) + num(tok.get("output")) + num(tok.get("reasoning")) + num(cache.get("write"))
        slot[0] += fresh
        slot[1] += num(cache.get("read"))
        model = (d.get("model") or {}).get("id") if isinstance(d.get("model"), dict) else d.get("modelID")
        model = model or "?"
        slot[2][model] = slot[2].get(model, 0) + fresh
    return out
def hermes_homes():
    found = [os.environ.get("HERMES_HOME"), os.path.join(HOME, ".hermes")]
    if not any(p and os.path.exists(os.path.join(p, "state.db")) for p in found):
        try:
            listed = subprocess.run(["docker", "ps", "--format", "{{.Names}}\t{{.Image}}"], capture_output=True, text=True, timeout=4).stdout
            for line in listed.splitlines():
                name, _, image = line.partition("\t")
                if "hermes" not in (name + image).lower(): continue
                shown = subprocess.run(["docker", "inspect", "-f", "{{json .Config.Env}}\t{{json .Mounts}}", name], capture_output=True, text=True, timeout=4).stdout
                env_text, _, mounts_text = shown.strip().partition("\t")
                env = dict(e.split("=", 1) for e in json.loads(env_text or "[]") if "=" in e)
                inside = env.get("HERMES_HOME") or os.path.join(env.get("HOME") or "/root", ".hermes")
                for m in sorted(json.loads(mounts_text or "[]"), key=lambda m: -len(m.get("Destination") or "")):
                    dest = (m.get("Destination") or "").rstrip("/")
                    if dest and (inside == dest or inside.startswith(dest + "/")):
                        found.append((m.get("Source") or "") + inside[len(dest):])
                        break
        except (OSError, subprocess.SubprocessError, ValueError): pass
    return [p for p in dict.fromkeys(found) if p and os.path.exists(os.path.join(p, "state.db"))]
def hermes_served(home):
    by_url = {}
    try:
        for line in open(os.path.join(home, "context_length_cache.yaml"), encoding="utf-8"):
            m = re.match(r"\s*(.+?)@(https?://[^:\s]+(?::\d+)?[^\s:]*):\s*\d+\s*$", line)
            if m: by_url.setdefault(m.group(2), set()).add(m.group(1))
    except OSError: return {}
    served = {}
    for url, names in by_url.items():
        if len(names) < 2: continue
        try:
            with urllib.request.urlopen(url.rstrip("/") + "/models", timeout=2) as r: ids = [d.get("id") for d in json.load(r).get("data", [])]
        except (OSError, ValueError, AttributeError): continue
        if len(ids) == 1 and ids[0] in names:
            for name in names: served[name] = ids[0]
    return served
def hermes():
    out = {}
    for home in hermes_homes():
        served = hermes_served(home)
        try:
            con = sqlite3.connect("file:" + quote(os.path.join(home, "state.db").replace("\\", "/"), safe="/:") + "?mode=ro", uri=True, timeout=2)
            cols = "last_seen, input_tokens, output_tokens, reasoning_tokens, cache_write_tokens, cache_read_tokens"
            try: rows = con.execute("select " + cols + ", model from session_model_usage where last_seen >= ?", (SINCE,)).fetchall()
            except sqlite3.Error: rows = [r + (None,) for r in con.execute("select " + cols + " from session_model_usage where last_seen >= ?", (SINCE,)).fetchall()]
        except sqlite3.Error: continue
        for seen, inp, outp, reasoning, write, read, model in rows:
            model = served.get(model, model)
            h = hour(seen)
            if h is None: continue
            slot = out.setdefault(str(h), [0, 0, {}])
            fresh = num(inp) + num(outp) + num(reasoning) + num(write)
            slot[0] += fresh
            slot[1] += num(read)
            slot[2][model or "?"] = slot[2].get(model or "?", 0) + fresh
    return out
try:
    with open(CACHE, encoding="utf-8") as f: cache = json.load(f)
    if cache.get("v") != 3: raise ValueError
except (OSError, ValueError): cache = {"v": 3, "files": {}}
files, kept = cache["files"], {}
def read(path, parse):
    try: st = os.stat(path)
    except OSError: return None
    if st.st_mtime < SINCE: return None
    seen = files.get(path)
    if not seen or seen["size"] != st.st_size or seen["mtime"] != st.st_mtime:
        try: seen = {"size": st.st_size, "mtime": st.st_mtime, "rows": parse(path)}
        except OSError: return None
    kept[path] = seen
    return seen["rows"]
claude_dir = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(HOME, ".claude")
codex_dir = os.environ.get("CODEX_HOME") or os.path.join(HOME, ".codex")
result = {"claude": {}, "codex": {}, "opencode": opencode(), "pi": {}, "hermes": hermes(), "antigravity": {}}
def add(name, h, fresh, cached, models):
    slot = result[name].setdefault(str(h), [0, 0, {}]); slot[0] += fresh; slot[1] += cached
    if len(slot) < 3: slot.append({})
    for model, n in models.items(): slot[2][model] = slot[2].get(model, 0) + n
replies = {}
for path in glob.glob(os.path.join(claude_dir, "projects", "**", "*.jsonl"), recursive=True):
    replies.update(read(path, claude) or {})
for h, fresh, cached, model in replies.values(): add("claude", h, fresh, cached, {model or "?": fresh})
for path in glob.glob(os.path.join(codex_dir, "sessions", "*", "*", "*", "*.jsonl")):
    for h, (fresh, cached, models) in (read(path, codex) or {}).items(): add("codex", h, fresh, cached, models)
steps = {}
for path in glob.glob(os.path.join(HOME, ".pi", "agent", "sessions", "*", "*.jsonl")):
    steps.update(read(path, pi) or {})
for h, fresh, cached, model in steps.values(): add("pi", h, fresh, cached, {model or "?": fresh})
for path in glob.glob(os.path.join(HOME, ".gemini", "antigravity-cli", "brain", "*", ".system_generated", "logs", "transcript_full.jsonl")):
    for h, fresh, cached, model in (read(path, agy) or {}).values(): add("antigravity", h, fresh, cached, {model or "?": fresh})
low = int(SINCE // 900 * 900)
for name in result: result[name] = {h: v for h, v in result[name].items() if int(h) >= low}
try:
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    with open(CACHE + ".tmp", "w", encoding="utf-8") as f: json.dump({"v": 3, "files": kept}, f)
    os.replace(CACHE + ".tmp", CACHE)
except OSError: pass
print(json.dumps(result))
`;

/** The harnesses the card tells apart, in the order it lists them, each with its color. */
export const HARNESSES = [
  { id: 'claude', name: 'Claude Code', color: '#d97757' },
  { id: 'codex', name: 'Codex', color: '#8b9cf7' },
  { id: 'opencode', name: 'OpenCode', color: '#6cc4a1' },
  { id: 'pi', name: 'Pi', color: '#d4b85c' },
  { id: 'hermes', name: 'Hermes', color: '#c9a6f0' },
  { id: 'antigravity', name: 'Antigravity', color: '#3186ff' },
];

/**
 * One machine's quarter hours, read by running the probe with `exec` (herdr's, or anything with its shape) there: `host` null
 * is this computer. Tries `python3`, then `python`; rejects when neither answers with the probe's JSON.
 */
export async function readMachineUsage(exec, host, days = 14) {
  const run = program => exec(program, ['-c', TOKEN_PROBE, String(days)], host == null ? { timeout: 120000 } : { on: host, timeout: 120000 }).catch(() => null);
  let r = await run('python3');
  if (!r || r.code !== 0) r = await run('python');
  if (!r || r.code !== 0) throw new Error((r?.stderr || 'No Python answered').trim().split('\n').at(-1));
  return JSON.parse(r.stdout.trim());
}

/** How often the sidebar reads every machine's usage again. */
export const USAGE_EVERY = 5 * 60 * 1000;

/** The key a machine's reading is kept under: its name, or `@local` for this computer. */
export const machineKey = machine => machine?.name ?? '@local';

/**
 * Whether it's time to read again: never read, read more than `USAGE_EVERY` ago, or a connected machine that has
 * neither a reading nor an error yet (it came online since).
 */
export function usageDue(state, list, now = Date.now()) {
  if (!state?.at || now - state.at >= USAGE_EVERY) return true;
  return list.some(m => m.layout === 'ready' && !(machineKey(m) in (state.hours ?? {})) && !(machineKey(m) in (state.errors ?? {})));
}

/**
 * Reads every connected machine of `list` (herdr's `machines()`) with `read(host)`, all at once: `{hours, errors, at}`,
 * each machine's quarter hours under its key. A machine that fails or isn't connected keeps what `previous` had for it, so the card
 * doesn't drop a machine while it's away.
 */
export async function collectUsage(list, read, previous = null, now = Date.now()) {
  const hours = {}, errors = {};
  await Promise.all(list.map(async machine => {
    const key = machineKey(machine);
    if (machine.layout !== 'ready') {
      if (previous?.hours?.[key]) hours[key] = previous.hours[key];
      return;
    }
    try { hours[key] = await read(machine.name ?? null); }
    catch (e) {
      errors[key] = String(e?.message ?? e);
      if (previous?.hours?.[key]) hours[key] = previous.hours[key];
    }
  }));
  return { hours, errors, at: now };
}

/** The local calendar day of `ms` as `YYYY-MM-DD`. */
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The last `count` days up to the one holding `now`, in the time zone the app runs in, oldest first, from every
 * machine's quarter hours added together (`{machine: {harness: {slot: [fresh, cached]}}}`): each day its key, its
 * start, each harness's fresh and cached tokens, and the day's fresh and cached totals. A quarter hour finds its day
 * by comparing numbers with where each day's date begins, with no date worked out for it, so a long reading stays
 * quick; one outside the days, or before the first day's start, is passed over. Where each date begins is worked out
 * from the date itself, not from the days' starts: where the clocks jump forward at midnight, today's start is 01:00 and
 * the earlier days' starts, a whole number of days back, keep that hour, though their dates begin at midnight.
 */
export function dailyUsage(byMachine, now = Date.now(), count = 14) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(d.getDate() - i);
    days.push({ key: dayKey(d.getTime()), start: d.getTime(), harnesses: {}, fresh: 0, cached: 0, today: i === 0 });
  }
  const begins = (key, later = 0) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d + later).getTime() / 1000; };
  const starts = days.map(d => begins(d.key)), from = days[0].start / 1000, to = begins(days.at(-1).key, 1);
  for (const machine of Object.values(byMachine ?? {})) {
    for (const [harness, hours] of Object.entries(machine ?? {})) {
      for (const hour of Object.keys(hours ?? {})) {
        const at = Number(hour);
        if (!(at >= from && at < to)) continue;
        const value = hours[hour];
        if (!Array.isArray(value)) continue;
        let low = 0, high = starts.length - 1;
        while (low < high) {
          const mid = (low + high + 1) >> 1;
          if (starts[mid] <= at) low = mid; else high = mid - 1;
        }
        const [fresh = 0, cached = 0] = value.map(Number);
        const day = days[low];
        const slot = day.harnesses[harness] ??= { fresh: 0, cached: 0 };
        slot.fresh += fresh; slot.cached += cached;
        day.fresh += fresh; day.cached += cached;
      }
    }
  }
  return days;
}

/**
 * The days the usage views show for the shared reading `state`, kept in `memo` (what the last call returned) and worked
 * out again only when a new reading lands or the day turns: `{at, today, days}`, days null before the first reading.
 */
export function usageDays(state, memo, now = Date.now()) {
  if (!state?.hours) return { at: null, today: null, days: null };
  const today = dayKey(now);
  return memo?.at === state.at && memo?.today === today ? memo : { at: state.at, today, days: dailyUsage(state.hours, now) };
}

/** A token count as the sidebar can hold it: 950, 46K, 2.8M, 12M, 1.6B. */
export function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return n >= 1e7 ? `${Math.round(n / 1e6)}M` : `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
}

/** Where harns's settings put token usage: `strip` (under the agents, the default) or `footer`. */
export function usagePlace(value) {
  return value === 'footer' ? 'footer' : 'strip';
}
