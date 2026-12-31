"""Lists the agent sessions kept on this machine, newest first, as one JSON array on stdout: Claude Code's, Codex's, Pi's,
OpenCode's, Hermes's, Antigravity's and Perplexity's, each { a: harness, id, title, prompt, cwd, start, at: last written, path }, times
in ms: `title` is the harness's own name for the session ("" when it gave none) and `prompt` its first typed message,
as written; the sidebar model names the row from them (pastTitle). The sidebar's Past
sessions runs it on every machine through `python3 -c`, so it stays one file with the standard library only, and reads only the start and
end of each log: a long session's log runs to tens of megabytes. Its arguments are the most to list and `since`, the
newest time the sidebar already has from this machine: when `since` is non-zero, only sessions last written at or after
`since` are read and printed, for the sidebar to merge into what it kept."""

import glob, json, os, re, sqlite3, subprocess, sys
from urllib.parse import quote, unquote
from datetime import datetime

HOME = os.path.expanduser("~")
HEAD_LINES = 400
TAIL_BYTES = 262144


def clean(text, most=140):
    """A message as one line: whitespace folded, at most `most` characters."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    return text[:most - 1] + "…" if len(text) > most else text


def named(title, first):
    """A session's `title` and `prompt`, or None when it has neither, so nothing to show."""
    got = {"title": clean(title), "prompt": clean(first, 300)}
    return got if any(got.values()) else None


def text_of(content):
    """The text of a message's content, a string or a list of parts."""
    if isinstance(content, str): return content
    if isinstance(content, list):
        return " ".join(str(c.get("text", "")) for c in content if isinstance(c, dict) and c.get("type") in ("text", "input_text"))
    return ""


def iso_ms(text):
    """An ISO 8601 time (`2026-11-23T10:00:00.123Z`) in ms, or None: fractions past microseconds and a Z are allowed."""
    m = re.match(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:?\d\d)?$", str(text or ""))
    if not m: return None
    zone = m.group(3) or "+00:00"
    zone = "+00:00" if zone == "Z" else zone[:3] + ":" + zone[-2:]
    try: return int(datetime.strptime(m.group(1) + (m.group(2) or ".0")[:7].ljust(7, "0") + zone.replace(":", ""), "%Y-%m-%dT%H:%M:%S.%f%z").timestamp() * 1000)
    except ValueError: return None


def typed(text):
    """Whether a user message is something the person typed, not a command echo, a reminder or an attached context."""
    t = text.strip()
    return bool(t) and (not t.startswith("<") or t.startswith("<hc ")) and not t.startswith("Caveat:") and not t.startswith("[Request interrupted")


def head(path):
    """The first lines of a log, parsed, skipping any that aren't JSON."""
    out = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for i, line in enumerate(f):
                if i >= HEAD_LINES: break
                try: out.append(json.loads(line))
                except ValueError: pass
    except OSError: pass
    return out


def tail(path):
    """The last lines of a log, parsed, newest last."""
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - TAIL_BYTES))
            lines = f.read().decode("utf-8", "replace").splitlines()[1 if size > TAIL_BYTES else 0:]
    except OSError: return []
    out = []
    for line in lines:
        try: out.append(json.loads(line))
        except ValueError: pass
    return out


def claude(path):
    """A Claude Code session: its title (the one set by hand, else Claude's own, else its summary), first message,
    folder and start."""
    cwd, first, start = None, None, None
    for o in head(path):
        if not isinstance(o, dict): continue
        cwd = cwd or o.get("cwd")
        start = start or iso_ms(o.get("timestamp"))
        if first is None and o.get("type") == "user" and not o.get("isMeta") and not o.get("isSidechain"):
            text = text_of((o.get("message") or {}).get("content"))
            if typed(text): first = text
        if cwd and first: break
    titles = {}
    for o in tail(path):
        if isinstance(o, dict) and o.get("type") in ("custom-title", "ai-title", "summary"):
            titles[o["type"]] = o.get("customTitle") or o.get("aiTitle") or o.get("summary")
    shown = named(titles.get("custom-title") or titles.get("ai-title") or titles.get("summary"), first)
    if not shown or not cwd: return None
    return {"a": "claude", "id": os.path.basename(path)[:-6], **shown, "cwd": cwd, "start": start}


def codex(path, names):
    """A Codex session started by the person: its name from Codex's index, its first message and folder."""
    lines = head(path)
    meta = lines[0].get("payload", {}) if lines and isinstance(lines[0], dict) and lines[0].get("type") == "session_meta" else None
    if not meta or meta.get("thread_source") not in (None, "user"): return None
    first = None
    for o in lines:
        p = o.get("payload") if isinstance(o, dict) else None
        if isinstance(p, dict) and o.get("type") == "event_msg" and p.get("type") == "user_message" and typed(str(p.get("message", ""))):
            first = p["message"]
            break
    sid = meta.get("id") or meta.get("session_id")
    shown = named(names.get(sid), first)
    if not sid or not shown: return None
    return {"a": "codex", "id": sid, **shown, "cwd": meta.get("cwd"), "start": iso_ms(meta.get("timestamp"))}


def pi(path):
    """A Pi session: its name when given one, its first message and folder."""
    lines = head(path)
    if not lines or not isinstance(lines[0], dict) or lines[0].get("type") != "session": return None
    first, name = None, None
    for o in lines + tail(path):
        if not isinstance(o, dict): continue
        if o.get("type") == "session_info" and o.get("name"): name = o["name"]
        m = o.get("message") if o.get("type") == "message" else None
        if first is None and isinstance(m, dict) and m.get("role") == "user" and typed(text_of(m.get("content"))):
            first = text_of(m.get("content"))
    shown = named(name, first)
    if not shown: return None
    return {"a": "pi", "id": lines[0].get("id"), **shown, "cwd": lines[0].get("cwd"), "start": iso_ms(lines[0].get("timestamp"))}


def opencode(limit, since=0):
    """OpenCode's sessions from its database, opened read-only: the top-level ones updated at or after `since`, newest
    first. Its placeholder name and a title model's leaked reasoning aren't titles."""
    base = os.environ.get("XDG_DATA_HOME") or os.path.join(HOME, ".local", "share")
    db = os.path.join(base, "opencode", "opencode.db")
    if not os.path.exists(db): return []
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(db.replace("\\", "/"), safe="/:"), uri=True, timeout=2)
        try:
            cols = [r[1] for r in con.execute("pragma table_info(session_v2)")]
            rows = con.execute("select id, %s, directory, time_created, time_updated from session_v2 where parent_id is null and time_updated >= ? order by time_updated desc limit ?"
                               % ("title" if "title" in cols else "''"), (since, limit)).fetchall()
            out = []
            for sid, title, cwd, start, at in rows:
                r = con.execute("select data from session_message where session_id = ? and type = 'user' order by seq limit 1", (sid,)).fetchone()
                try: first = json.loads(r[0]).get("text") if r else None
                except (ValueError, AttributeError): first = None
                if str(title or "").startswith(("New session - ", "<think>")): title = None
                shown = named(title, first)
                if shown: out.append({"a": "opencode", "id": sid, **shown, "cwd": cwd, "start": int(start), "at": int(at), "path": db + "#" + sid})
            return out
        finally:
            con.close()
    except sqlite3.Error:
        return []


def hermes_homes():
    """Every Hermes home here with sessions: $HERMES_HOME, ~/.hermes, else each Hermes container's (its HERMES_HOME
    through the mount it's under), as core/readers/hermes.py finds them."""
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


def hermes(limit, since=0):
    """Hermes's terminal sessions (not its gateway's) from each home's database, opened read-only, active at or after
    `since`, newest first. Hermes works in its own folder, so a session reopens from the home folder (`~`)."""
    out = []
    floor = (since - 1) / 1000.0 if since else 0
    for home in hermes_homes():
        db = os.path.join(home, "state.db")
        try:
            con = sqlite3.connect("file:%s?mode=ro" % quote(db.replace("\\", "/"), safe="/:"), uri=True, timeout=2)
            try:
                rows = con.execute("select id, title, started_at, coalesce(last_activity_at, ended_at, started_at) from sessions where parent_session_id is null"
                                   " and source in ('local', 'tui', 'cli') and message_count > 0 and coalesce(last_activity_at, ended_at, started_at) >= ? order by 4 desc limit ?",
                                   (floor, limit)).fetchall()
                for sid, title, start, at in rows:
                    at_ms = int(at * 1000)
                    if since and at_ms < since: continue
                    r = con.execute("select content from messages where session_id = ? and role = 'user' order by id limit 1", (sid,)).fetchone()
                    shown = named(title, r[0] if r else None)
                    if shown: out.append({"a": "hermes", "id": sid, **shown, "cwd": "~", "start": int(start * 1000), "at": at_ms, "path": db + "#" + sid})
            finally:
                con.close()
        except sqlite3.Error:
            continue
    return out


def agy_history(root):
    """Each agy conversation's fallback workspace folder from its prompt history, read only when a summary lacks one."""
    where = {}
    try:
        with open(os.path.join(root, "history.jsonl"), encoding="utf-8", errors="replace") as f:
            for line in f:
                try: o = json.loads(line)
                except ValueError: continue
                if isinstance(o, dict) and isinstance(o.get("conversationId"), str) and isinstance(o.get("workspace"), str):
                    where.setdefault(o["conversationId"], o["workspace"])
    except OSError: pass
    return where


def agy(limit, since=0):
    """agy's (Antigravity CLI's) conversations from its summaries, newest first, without sub-conversations, modified at
    or after `since`: the folder from the summary or its prompt history, the title from the summary, and its first
    prompt. The path is its log, as the session reader gives it. A file URI becomes a path for this system
    (file:///C:/x as C:/x on Windows)."""
    root = os.path.join(HOME, ".gemini", "antigravity-cli")
    out = []
    stamp = lambda t: datetime.fromisoformat(re.sub(r"(\.\d{6})\d*", r"\1", str(t)).replace(" ", "T").replace("Z", "+00:00")).timestamp()
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(os.path.join(root, "conversation_summaries.db").replace("\\", "/"), safe="/:"), uri=True, timeout=2)
        try:
            rows = con.execute("select conversation_id, title, last_modified_time, workspace_uris from conversation_summaries where step_count > 0 and conversation_id"
                               " not in (select conversation_id from conversation_parents) order by last_modified_time desc limit ?", (limit,)).fetchall()
        finally:
            con.close()
    except sqlite3.Error: return out
    due = []
    for cid, title, changed, uris in rows:
        try: at_ms = int(stamp(changed) * 1000)
        except ValueError: continue
        if since and at_ms < since: continue
        due.append((cid, title, changed, uris, at_ms))
    if not due: return out
    where = None
    for cid, title, changed, uris, at_ms in due:
        log = os.path.join(root, "brain", cid, ".system_generated", "logs", "transcript_full.jsonl")
        try:
            with open(log, encoding="utf-8", errors="replace") as f: first = json.loads(f.readline())
        except (OSError, ValueError): continue
        if not isinstance(first, dict): continue
        try: uri = next((u for u in json.loads(uris) if isinstance(u, str)), "")
        except (ValueError, TypeError): uri = ""
        said = None
        if first.get("type") == "USER_INPUT":
            m = re.search(r"(?s)<USER_REQUEST>\s*(.*)\s*</USER_REQUEST>", str(first.get("content") or ""))
            said = m.group(1) if m else None
        try: start = int(stamp(first.get("created_at") or changed) * 1000)
        except ValueError: continue
        if uri.startswith("file://"): cwd = unquote(uri[7:])
        else:
            if where is None: where = agy_history(root)
            cwd = where.get(cid, "~")
        if re.match(r"^/[A-Za-z]:", cwd): cwd = cwd[1:]
        shown = named(title, said)
        if shown: out.append({"a": "agy", "id": cid, **shown, "cwd": cwd, "start": start, "at": at_ms, "path": log})
    return out

def perplexity(limit, since=0):
    """Perplexity Computer's sessions from its transcripts, newest first, modified at or after `since`: the title from the
    running CLI's session record when it has one (closed sessions gave none), the transcript's folder and start, and its
    first typed message."""
    base = os.path.expanduser(os.environ["PPLX_HOME"]) if os.environ.get("PPLX_HOME") else HOME
    root = os.path.join(base, ".perplexity", "computer", "runtime", "prod")
    titles = {}
    for record in glob.glob(os.path.join(root, "sessions", "*.json")):
        try:
            with open(record, encoding="utf-8") as f: o = json.load(f)
            if isinstance(o, dict) and o.get("sessionId"): titles[o["sessionId"]] = o.get("title") or ""
        except (OSError, ValueError): pass
    due = []
    for path in glob.glob(os.path.join(root, "transcripts", "*.jsonl")):
        try: at_ms = int(os.path.getmtime(path) * 1000)
        except OSError: continue
        if since and at_ms < since: continue
        due.append((at_ms, path))
    due.sort(reverse=True)
    out = []
    for at_ms, path in due[:limit]:
        sid = os.path.basename(path)[:-6]
        cwd, start, first = None, None, None
        for o in head(path):
            if not isinstance(o, dict): continue
            if o.get("type") == "session":
                cwd, start = cwd or o.get("folder"), start or iso_ms(o.get("ts"))
            elif o.get("type") == "item" and isinstance(o.get("item"), dict):
                it = o["item"]
                if first is None and it.get("kind") == "user_message" and typed(str(it.get("text") or "")):
                    first = it.get("text")
            if cwd and first: break
        shown = named(titles.get(sid, ""), first)
        if shown and cwd:
            out.append({"a": "perplexity", "id": sid, **shown, "cwd": cwd, "start": start, "at": at_ms, "path": path})
    return out


def codex_names(root):
    """The names Codex gave its sessions, by id, from its index (the last name each got)."""
    names = {}
    try:
        with open(os.path.join(root, "session_index.jsonl"), encoding="utf-8", errors="replace") as f:
            for line in f:
                try: o = json.loads(line)
                except ValueError: continue
                if isinstance(o, dict) and o.get("id") and o.get("thread_name"): names[o["id"]] = o["thread_name"]
    except OSError: pass
    return names


def logs():
    """Every session log on this machine as (path, reader), with how to read each."""
    found = []
    claude_dirs = [d for d in [os.environ.get("CLAUDE_CONFIG_DIR"), os.path.join(HOME, ".claude")] if d]
    for d in dict.fromkeys(os.path.abspath(os.path.expanduser(d)) for d in claude_dirs):
        found += [(p, claude) for p in glob.glob(os.path.join(d, "projects", "*", "*.jsonl"))]
    root = os.path.expanduser(os.environ.get("CODEX_HOME") or os.path.join(HOME, ".codex"))
    names = []
    def read_codex(p):
        if not names: names.append(codex_names(root))
        return codex(p, names[0])
    found += [(p, read_codex) for p in glob.glob(os.path.join(root, "sessions", "**", "rollout-*.jsonl"), recursive=True)]
    found += [(p, pi) for p in glob.glob(os.path.join(HOME, ".pi", "agent", "sessions", "*", "*.jsonl"))]
    return found


def main(limit, since):
    """The newest `limit` sessions written at or after `since` (all of them when `since` is 0), read newest first until
    that many have something to show."""
    dated = []
    for path, read in logs():
        try: dated.append((os.path.getmtime(path), path, read))
        except OSError: pass
    dated.sort(key=lambda x: x[0], reverse=True)
    out = []
    for at, path, read in dated:
        if len(out) >= limit: break
        ms = int(at * 1000)
        if since and ms < since: break
        try: item = read(path)
        except Exception: item = None
        if item:
            item.update({"at": ms, "path": path})
            out.append(item)
    shown = sorted(out + opencode(limit, since) + hermes(limit, since) + agy(limit, since) + perplexity(limit, since), key=lambda x: x["at"], reverse=True)[:limit]
    sys.stdout.write(json.dumps(shown, ensure_ascii=True))


main(int(sys.argv[1]) if len(sys.argv) > 1 else 2000, int(sys.argv[2]) if len(sys.argv) > 2 else 0)
