import subprocess, time, zlib

HERMES_TERMINAL_SOURCES = ("local", "tui", "cli")
HERMES_CACHE = os.path.join(HOME, ".cache", "harns", "hermes-homes.json")

def docker_hermes_homes():
    """Hermes containers' homes as host folders (HERMES_HOME or ~/.hermes, through its mount); cached a minute."""
    try:
        with open(HERMES_CACHE, encoding="utf-8") as f: kept = json.load(f)
        if time.time() - kept.get("at", 0) < 60: return kept.get("homes") or []
    except (OSError, ValueError, AttributeError): pass
    homes = []
    try:
        listed = subprocess.run(["docker", "ps", "--format", "{{.Names}}\t{{.Image}}"], capture_output=True, text=True, timeout=4).stdout
        for line in listed.splitlines():
            name, _, image = line.partition("\t")
            if "hermes" not in (name + image).lower(): continue
            shown = subprocess.run(["docker", "inspect", "-f", "{{json .Config.Env}}\t{{json .Mounts}}", name], capture_output=True, text=True, timeout=4).stdout
            env_text, _, mounts_text = shown.strip().partition("\t")
            env = dict(e.split("=", 1) for e in (loads(env_text) or []) if "=" in e)
            inside = env.get("HERMES_HOME") or os.path.join(env.get("HOME") or "/root", ".hermes")
            for m in sorted(loads(mounts_text) or [], key=lambda m: -len(m.get("Destination") or "")):
                dest = (m.get("Destination") or "").rstrip("/")
                if dest and (inside == dest or inside.startswith(dest + "/")):
                    homes.append((m.get("Source") or "") + inside[len(dest):])
                    break
    except (OSError, subprocess.SubprocessError, ValueError): pass
    try:
        os.makedirs(os.path.dirname(HERMES_CACHE), exist_ok=True)
        with open(HERMES_CACHE + ".tmp", "w", encoding="utf-8") as f: json.dump({"at": time.time(), "homes": homes}, f)
        os.replace(HERMES_CACHE + ".tmp", HERMES_CACHE)
    except OSError: pass
    return homes

def hermes_homes():
    """Every Hermes home on this machine that has sessions: $HERMES_HOME, ~/.hermes, and those of Hermes containers."""
    found = [os.environ.get("HERMES_HOME"), os.path.join(HOME, ".hermes")]
    if not any(p and os.path.exists(os.path.join(p, "state.db")) for p in found): found += docker_hermes_homes()
    homes = []
    for p in found:
        if p and p not in homes and os.path.exists(os.path.join(p, "state.db")): homes.append(p)
    return homes

def hermes_in_container():
    """True when this machine's Hermes is a container's: no home of its own here, one through a container's mount."""
    local = [os.environ.get("HERMES_HOME"), os.path.join(HOME, ".hermes")]
    return not any(p and os.path.exists(os.path.join(p, "state.db")) for p in local) and bool(hermes_homes())

ROOT_VARS["hermes"] = hermes_homes
WHERE["hermes"] = lambda: ["container"] if hermes_in_container() else []

def hermes_open(db):
    """The database opened read-only, or None when it can't be."""
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(db, safe="/:\\"), uri=True, timeout=2)
        con.execute("select 1 from sessions limit 1")
        return con
    except sqlite3.Error:
        return None

def hermes_call(name, args):
    """A Hermes tool call as a chat step: its terminal, files, search, web, browser and helper agents."""
    a = loads(args) if isinstance(args, str) else args
    a = a if isinstance(a, dict) else {}
    path = a.get("path") or a.get("file_path")
    if name in ("terminal", "process"): return {"k": "shell", "d": short(a.get("command"), 400)}
    if name == "execute_code": return {"k": "shell", "d": short(a.get("code"), 400)}
    if name == "read_file":
        return {"k": "image" if re.search(r"\.(png|jpe?g|gif|webp)$", str(path or ""), re.I) else "read", "d": leaf(path)}
    if name in ("write_file", "patch"): return {"k": "edit", "d": leaf(path), "n": 1}
    if name in ("search_files", "session_search"): return {"k": "search", "d": short(a.get("pattern") or a.get("query") or path, 200)}
    if name.startswith("web_") or name.startswith("browser"):
        urls = a.get("urls")
        return {"k": "web", "d": short(a.get("query") or a.get("url") or (urls[0] if isinstance(urls, list) and urls else ""), 200)}
    if name == "vision_analyze": return {"k": "image", "d": leaf(a.get("image_url") or path)}
    if name == "todo": return {"k": "todo", "d": ""}
    if name == "delegate_task": return {"k": "agent", "d": short(a.get("goal") or a.get("task"), 200)}
    return {"k": "other", "d": name}

def hermes_output(content):
    """A tool result as text: the output (and error) Hermes's terminal gives, else what the tool returned."""
    d = loads(content) if isinstance(content, str) and content[:1] in "{[" else None
    if isinstance(d, dict) and any(k in d for k in ("output", "content", "result", "error")):
        parts = [str(d[k]) for k in ("output", "content", "result") if d.get(k) not in (None, "")]
        if d.get("error"): parts.append(str(d["error"]))
        return "\n".join(parts)
    return str(content or "")

def hermes_texts(con, sid, count=3):
    """A session's last few message texts from the person or Hermes, newest first."""
    rows = con.execute("select content from messages where session_id = ? and role in ('user', 'assistant') and content != '' order by id desc limit 20", (sid,)).fetchall()
    return [split_hc(str(c))[1] for (c,) in rows if c and str(c).strip()][:count]

def find_hermes():
    """This terminal's session: one written since it started (any home) from a terminal (HERMES_TERMINAL_SOURCES: CLI,
    TUI; the gateway's, telegram and the like, are other conversations); a known one kept while newest. Beside other
    Hermes terminals (A.peers) a newer session is likelier theirs, so the known one is kept and read while the screen is
    asked for: it moves to a newer one only when this screen shows that one's messages (this Hermes's /new or /resume).
    Else the one the screen shows."""
    since = A.created / 1000 - 10 if A.created else 0
    marks = ",".join("?" * len(HERMES_TERMINAL_SOURCES))
    found = []
    for home in hermes_homes():
        db = os.path.join(home, "state.db")
        con = hermes_open(db)
        if con is None: continue
        rows = con.execute("select coalesce(last_activity_at, started_at), id from sessions where parent_session_id is null and source in (%s)"
                           " and coalesce(last_activity_at, started_at) >= ?" % marks, (*HERMES_TERMINAL_SOURCES, since)).fetchall()
        found += [(at, db, sid, con) for at, sid in rows]
    if not found:
        if not hermes_homes(): state["waiting"] = "Couldn't find where this Hermes keeps its sessions."
        return None
    found.sort(key=lambda r: r[0], reverse=True)
    paths = [db + "#" + sid for _, db, sid, _ in found]
    cons = {db + "#" + sid: con for _, db, sid, con in found}
    texts = lambda p: hermes_texts(cons[p], p.split("#", 1)[1])
    if A.known and A.known == paths[0]: return A.known
    if A.known and A.peers and A.known in paths:
        if not A.screen:
            state["need"] = "screen"
            return A.known
        return pick_session(paths[:paths.index(A.known) + 1], texts) or A.known
    return pick_session(list(cons), texts)

def hermes_runs_with(con, sid):
    """The session's model (Hermes keeps token totals only, so no context share)."""
    row = con.execute("select model from sessions where id = ?", (sid,)).fetchone()
    if row and row[0]: state["meta"]["model"] = row[0]

HERMES_ROWS = "session_id = ? and role in ('user', 'assistant', 'tool')"
HERMES_COLS = "id, role, content, tool_call_id, tool_calls, timestamp, token_count, reasoning, reasoning_content"

def hermes_marks(con, sid, a, b):
    """Fingerprints (count, checksum of the shown fields and active) of the rows up to a and b, in one pass."""
    active = "coalesce(active, 1)" if any(c[1] == "active" for c in con.execute("pragma table_info(messages)")) else "1"
    n, crc, marks = 0, 0, {}
    for row in con.execute("select " + active + ", " + HERMES_COLS + " from messages where " + HERMES_ROWS + " and id <= ? order by id", (sid, max(a, b))):
        for upto in (a, b):
            if upto not in marks and row[1] > upto: marks[upto] = "%d.%08x" % (n, crc)
        n += 1
        crc = zlib.crc32(repr(row).encode("utf-8", "replace"), crc)
    return [marks.get(upto, "%d.%08x" % (n, crc)) for upto in (a, b)]

def parse_hermes(path):
    """The rows after --offset (read_rows), or the last MAX_ENTRIES when starting over, read in one snapshot: a row
    Hermes adds meanwhile waits for the next read rather than being given twice."""
    db, sid = path.split("#", 1)
    con = hermes_open(db)
    if con is None: return
    hermes_runs_with(con, sid)
    con.execute("begin")
    newest = con.execute("select coalesce(max(id), 0) from messages where " + HERMES_ROWS, (sid,)).fetchone()[0]
    after = read_rows(path, newest, lambda a, b: hermes_marks(con, sid, a, b))
    rows = con.execute("select " + HERMES_COLS + " from messages where " + HERMES_ROWS + " and id > ? and id <= ? order by id desc limit ?",
                       (sid, after, newest, -1 if after else MAX_ENTRIES)).fetchall()[::-1]
    for rid, role, content, call_id, calls, at, tokens, reasoning, reasoning_content in rows:
        if role == "user":
            add_message("user", "", *placed_images(content or ""))
            add_tick(at, prompt=True)
        elif role == "assistant":
            add_tick(at, mid=str(rid), out=tokens)
            add_reasoning(reasoning or reasoning_content)
            add_message("assistant", "final", content)
            for c in (loads(calls) if calls else None) or []:
                if not isinstance(c, dict): continue
                f = c.get("function") or {}
                add_call(hermes_call(str(f.get("name", "")), f.get("arguments")), str(c.get("id") or c.get("call_id") or ""))
        elif role == "tool":
            add_tick(at)
            set_output(str(call_id or ""), hermes_output(content))

def hermes_start():
    """The model a new Hermes session starts with: model.default in its home's config.yaml (any home, a container's
    included), there before the session's first message reaches state.db."""
    for home in hermes_homes():
        try:
            with open(os.path.join(home, "config.yaml"), encoding="utf-8") as f: text = f.read()
        except OSError: continue
        block = re.search(r"(?m)^model:[ \t]*\n((?:[ \t]+.*(?:\n|$))*)", text)
        found = block and re.search(r"(?m)^[ \t]+default:[ \t]*['\"]?([^'\"\n#]+?)['\"]?[ \t]*$", block.group(1))
        if found: return {"model": found.group(1).strip()}
    return {}

READERS["hermes"] = (find_hermes, parse_hermes)
STARTS["hermes"] = hermes_start
