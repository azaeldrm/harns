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

def opencode_has(con, table):
    """Whether the database has `table`: versions differ in where they keep a reply's content and metadata."""
    return con.execute("select 1 from sqlite_master where type = 'table' and name = ?", (table,)).fetchone()

def opencode_parts(con, mid, message):
    """A reply's parts in order: their own rows (session_part), or the message's content where it has none."""
    rows = con.execute("select data from session_part where message_id = ? order by ordinal", (mid,)) if opencode_has(con, "session_part") else []
    return [loads(data) for (data,) in rows] or message.get("content") or []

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
    for mid, kind, data in con.execute("select id, type, data from session_message where session_id = ? and type in ('user', 'assistant') order by seq desc limit 20", (sid,)):
        d = loads(data)
        if not isinstance(d, dict): continue
        text = d.get("text", "") if kind == "user" else content_text(opencode_parts(con, mid, d))
        if str(text).strip(): texts.append(str(text))
        if len(texts) >= count: break
    return texts

def opencode_runs_with(con, sid):
    """The agent (its mode), model and context of the session's newest reply that says, from its own row or else the
    earlier versions' message table. A newer compaction row clears context to 0 until the next reply."""
    meta = state["meta"]
    compacted = False
    for table, reply, order in (("session_message", "type in ('assistant', 'compaction')", "seq"), ("message", "1", "time_created")):
        if not opencode_has(con, table): continue
        kind_col = "type, " if table == "session_message" else "'assistant', "
        for kind, data in con.execute(f"select {kind_col}data from {table} where session_id = ? and {reply} order by {order} desc limit 20", (sid,)):
            if kind == "compaction":
                if "model" not in meta: compacted = True
                continue
            d = loads(data)
            if not isinstance(d, dict) or d.get("role", "assistant") != "assistant": continue
            model, tok = d.get("model"), d.get("tokens") or {}
            cache = tok.get("cache") or {}
            found = {"model": model.get("id") if isinstance(model, dict) else d.get("modelID"), "mode": d.get("agent") or d.get("mode"),
                     "context": 0 if compacted else sum(int(n or 0) for n in (tok.get("input"), cache.get("read"), cache.get("write")))}
            for k, v in found.items():
                if v or (k == "context" and compacted): meta.setdefault(k, v)
            if any(found.values()) or compacted: break
        if len(meta) > 2: return
    if compacted and "context" not in meta: meta["context"] = 0

def parse_opencode(path):
    """The rows after --offset (read_rows), or the last MAX_ENTRIES when starting over, read in one snapshot. A reply
    OpenCode is streaming changes its row in place, so reads start over until it's done, as the whole
    session was read every time before; an idle session's reads give only what's new. A part can change without
    its message's row, so the offset's fingerprint covers both."""
    db, sid = path.split("#", 1)
    con = opencode_open(db)
    if con is None: return
    cols = {r[1] for r in con.execute("pragma table_info(session_message)")}
    times = "time_created, time_updated" if {"time_created", "time_updated"} <= cols else "null, null"
    con.execute("begin")
    opencode_runs_with(con, sid)
    newest = con.execute("select coalesce(max(seq), 0) from session_message where session_id = ?", (sid,)).fetchone()[0]
    if opencode_has(con, "session_part"):
        marked = "select m.seq, m.data, p.data from session_message m left join session_part p on p.message_id = m.id where m.session_id = ? and m.seq <= ? order by m.seq, p.ordinal"
    else: marked = "select seq, data from session_message where session_id = ? and seq <= ? order by seq"
    marks = lambda a, b: row_marks(((r[0], r) for r in con.execute(marked, (sid, max(a, b)))), a, b)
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
        elif kind == "compaction":
            status = str(d.get("status") or "")
            if status and status != "completed": state["meta"]["compacting"] = True
            else: add_compact(str(d.get("reason") or ""))
        elif kind == "assistant":
            add_tick(secs(made))
            add_tick(secs(changed), mid=str(rid), out=(d.get("tokens") or {}).get("output") if isinstance(d.get("tokens"), dict) else None)
            for c in opencode_parts(con, rid, d):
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
