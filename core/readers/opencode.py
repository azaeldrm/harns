def opencode_db():
    """Where OpenCode keeps its sessions: one SQLite file under the data folder."""
    base = os.environ.get("XDG_DATA_HOME") or os.path.join(HOME, ".local", "share")
    return os.path.join(base, "opencode", "opencode.db")

def opencode_open(db):
    """The database opened read-only, or None when it can't be."""
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(db, safe="/:\\"), uri=True, timeout=2)
        con.execute("select 1 from session_v2 limit 1")
        return con
    except sqlite3.Error:
        return None

def opencode_call(name, inp):
    inp = inp if isinstance(inp, dict) else {}
    path = inp.get("path") or inp.get("filePath") or inp.get("file_path")
    if name in ("shell", "bash"): return {"k": "shell", "d": short(inp.get("command"), 400)}
    if name == "read":
        return {"k": "image" if re.search(r"\.(png|jpe?g|gif|webp)$", str(path or ""), re.I) else "read", "d": leaf(path)}
    if name in ("edit", "write", "patch", "multiedit"): return {"k": "edit", "d": leaf(path), "n": 1}
    if name in ("grep", "glob", "list", "ls", "find"): return {"k": "search", "d": short(inp.get("pattern") or path, 200)}
    if name in ("webfetch", "websearch"): return {"k": "web", "d": short(inp.get("url") or inp.get("query"), 200)}
    if name in ("todowrite", "todoread"): return {"k": "todo", "d": ""}
    if name == "task": return {"k": "agent", "d": short(inp.get("description"), 200)}
    return {"k": "other", "d": name}

def opencode_recorded(con):
    """The session OpenCode itself reports for this terminal (hc's status records, keyed by session id: --recorded), or
    None when it reports none this database has, or several."""
    found = [sid for sid in dict.fromkeys(A.recorded.split(",")) if sid
             and con.execute("select 1 from session_v2 where id = ? and parent_id is null", (sid,)).fetchone()]
    return found[0] if len(found) == 1 else None

def find_opencode():
    """The session OpenCode reports for the terminal (opencode_recorded), whatever the chat knew. Without one, the
    terminal's folders' sessions updated since it started, else (one resumed from elsewhere) any the screen confirms;
    a known one followed (follow_known), or kept while it's there."""
    db = opencode_db()
    if not os.path.exists(db): return None
    con = opencode_open(db)
    if con is None:
        state["waiting"] = "This OpenCode keeps sessions in a format the chat doesn't read yet."
        return None
    recorded = opencode_recorded(con)
    if recorded: return db + "#" + recorded
    since = A.created - 10000 if A.created else 0
    query = "select time_updated, id from session_v2 where parent_id is null and time_updated >= ?"
    rows = []
    for cwd in candidate_cwds() or ([A.cwd] if A.cwd else []):
        rows += con.execute(query + " and directory = ?", (since, cwd)).fetchall()
    confirm = not rows
    if confirm: rows = con.execute(query, (since,)).fetchall()
    paths = [db + "#" + sid for _, sid in sorted(rows, reverse=True)]
    texts = lambda p: opencode_texts(con, p.split("#", 1)[1])
    if A.known in paths: return follow_known(paths, texts)
    if A.known.startswith(db + "#") and con.execute("select 1 from session_v2 where id = ?", (A.known.split("#", 1)[1],)).fetchone(): return A.known
    return pick_session(paths, texts, confirm)

def opencode_texts(con, sid, count=3):
    """A session's last few message texts from the person or OpenCode, newest first."""
    texts = []
    for kind, data in con.execute("select type, data from session_message where session_id = ? and type in ('user', 'assistant') order by seq desc limit 20", (sid,)):
        d = loads(data)
        if not isinstance(d, dict): continue
        text = d.get("text", "") if kind == "user" else "\n".join(str(c.get("text", "")) for c in d.get("content") or [] if isinstance(c, dict) and c.get("type") == "text")
        if str(text).strip(): texts.append(str(text))
        if len(texts) >= count: break
    return texts

def opencode_runs_with(con, sid):
    """The agent (its mode), model and context of the session's newest reply, from OpenCode's message table."""
    try: row = con.execute("select data from message where session_id = ? order by time_created desc limit 20", (sid,)).fetchall()
    except Exception: return
    for (data,) in row:
        d = loads(data)
        if not isinstance(d, dict) or d.get("role") != "assistant": continue
        tok = d.get("tokens") or {}
        cache = tok.get("cache") or {}
        meta = state["meta"]
        if d.get("modelID"): meta["model"] = d.get("modelID")
        if d.get("agent") or d.get("mode"): meta["mode"] = d.get("agent") or d.get("mode")
        meta["context"] = int(tok.get("input") or 0) + int(cache.get("read") or 0) + int(cache.get("write") or 0)
        return

def parse_opencode(path):
    """The rows after --offset (read_rows), or the last MAX_ENTRIES when starting over, read in one snapshot. A reply
    OpenCode is streaming changes its row in place, so reads start over until it's done, as the whole
    session was read every time before; an idle session's reads give only what's new."""
    db, sid = path.split("#", 1)
    con = opencode_open(db)
    if con is None: return
    opencode_runs_with(con, sid)
    cols = {r[1] for r in con.execute("pragma table_info(session_message)")}
    times = "time_created, time_updated" if {"time_created", "time_updated"} <= cols else "null, null"
    con.execute("begin")
    newest = con.execute("select coalesce(max(seq), 0) from session_message where session_id = ?", (sid,)).fetchone()[0]
    marks = lambda a, b: row_marks(((r[0], r) for r in con.execute("select seq, data from session_message where session_id = ? and seq <= ? order by seq", (sid, max(a, b)))), a, b)
    after = read_rows(path, newest, marks)
    rows = con.execute(f"select type, data, id, {times} from session_message where session_id = ? and seq > ? and seq <= ? order by seq desc limit ?",
                       (sid, after or -1, newest, -1 if after else MAX_ENTRIES)).fetchall()[::-1]
    secs = lambda v: None if not isinstance(v, (int, float)) else v / 1000 if v > 1e11 else float(v)
    for kind, data, rid, made, changed in rows:
        d = loads(data)
        if not isinstance(d, dict): continue
        if kind == "user":
            add_message("user", "", *placed_images(d.get("text", "")))
            add_tick(secs(made), prompt=True)
        elif kind == "assistant":
            add_tick(secs(made))
            add_tick(secs(changed), mid=str(rid), out=(d.get("tokens") or {}).get("output") if isinstance(d.get("tokens"), dict) else None)
            for c in d.get("content") or []:
                if not isinstance(c, dict): continue
                if c.get("type") == "text": add_message("assistant", "final", c.get("text"))
                elif c.get("type") == "reasoning": add_reasoning(c.get("text"))
                elif c.get("type") == "tool":
                    cid = str(c.get("id", ""))
                    st = c.get("state") or {}
                    add_call(opencode_call(str(c.get("name", "")), st.get("input")), cid)
                    out = "\n".join(str(x.get("text", "")) for x in st.get("content") or [] if isinstance(x, dict) and x.get("type") == "text")
                    if out: set_output(cid, out)

READERS["opencode"] = (find_opencode, parse_opencode)
