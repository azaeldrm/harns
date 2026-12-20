AGY = os.path.join(HOME, ".gemini", "antigravity-cli")
AGY_TOOLS = {"run_command": "shell", "read_file": "read", "view_file": "read", "write_file": "edit", "replace_file_content": "edit",
             "edit_file": "edit", "grep_search": "search", "find_by_name": "search", "list_dir": "search", "codebase_search": "search",
             "search_web": "web", "read_url_content": "web"}

def agy_folder(p):
    """A folder as compared: a file URI as a path (file:///C:/x as C:/x), normalized for this system."""
    p = str(p or "")
    if p.startswith("file://"):
        from urllib.parse import unquote
        p = unquote(p[7:])
    if re.match(r"^/[A-Za-z]:", p): p = p[1:]
    return os.path.normcase(os.path.normpath(p)) if p else ""

def agy_query(name, sql, args=()):
    """Rows of one of agy's databases (a path under its folder), read-only; [] when it can't be read."""
    con = db_open(os.path.join(AGY, name))
    if con is None: return []
    try: return con.execute(sql, args).fetchall()
    except Exception: return []
    finally: con.close()

def proto_field(data, want):
    """The last value of field `want` in a protobuf message (a number, or a nested message's or string's bytes), or None."""
    def varint(i):
        value = shift = 0
        while True:
            byte = data[i]; i += 1; value |= (byte & 127) << shift; shift += 7
            if byte < 128: return value, i
    i, found = 0, None
    while i < len(data):
        key, i = varint(i)
        kind, value = key & 7, None
        if kind == 0: value, i = varint(i)
        elif kind == 1: i += 8
        elif kind == 5: i += 4
        elif kind == 2:
            size, i = varint(i)
            value, i = data[i:i + size], i + size
        else: return None
        if key >> 3 == want: found = value
    return found

def agy_window(cid):
    """The context window agy works with for a conversation, as it noted with its newest request: the maximum in that
    request's ContextWindowMetadata (gen_metadata, fields 1.9.10, then 4) in the conversation's own database; or None."""
    for (data,) in agy_query(os.path.join("conversations", cid + ".db"), "select data from gen_metadata order by idx desc limit 1"):
        try:
            for field in (1, 9, 10): data = proto_field(data, field) or b""
            window = proto_field(data, 4)
        except (IndexError, TypeError): return None
        return window if isinstance(window, int) and window > 0 else None
    return None

def agy_title(cid):
    """The title agy gave a conversation (its summaries), or "": agy sets no terminal title that says it."""
    for (title,) in agy_query("conversation_summaries.db", "select title from conversation_summaries where conversation_id = ?", (cid,)):
        return short(title, 200) if title else ""
    return ""

def agy_workspaces():
    """Each conversation's folder, from agy's summaries (workspace_uris) and prompt history."""
    found = {}
    for cid, uris in agy_query("conversation_summaries.db", "select conversation_id, workspace_uris from conversation_summaries"):
        listed = loads(uris or "")
        first = next((u for u in listed if isinstance(u, str)), "") if isinstance(listed, list) else ""
        if first.startswith("file://"): found[cid] = agy_folder(first)
    try:
        with open(os.path.join(AGY, "history.jsonl"), encoding="utf-8") as f:
            for line in f:
                o = loads(line)
                if isinstance(o, dict) and isinstance(o.get("conversationId"), str) and isinstance(o.get("workspace"), str):
                    found.setdefault(o["conversationId"], agy_folder(o["workspace"]))
    except OSError: pass
    return found

def agy_mode():
    """The mode agy was started in (--mode), else its default (auto); after a tap the screen tells the current one."""
    for pid in terminal_pids():
        try:
            with open("/proc/%d/cmdline" % pid, "rb") as f: args = f.read().decode("utf-8", "replace").split("\0")
        except OSError: continue
        for i, a in enumerate(args):
            if a == "--mode" and i + 1 < len(args): return args[i + 1]
            if a.startswith("--mode="): return a[7:]
    return "auto"

def agy_open():
    """The conversations the terminal's agy has open, by the databases and presence locks its process holds (/proc, Linux),
    without those of agents inside another conversation; [] where that can't be seen. An idle agy closes the database but
    keeps the lock, so the lock still tells its conversation from others in the folder, whose words its screen may repeat."""
    for pid in terminal_pids() if os.path.isdir("/proc") else []:
        held = set()
        for fd in glob.glob("/proc/%d/fd/*" % pid):
            try: m = re.search(r"/(?:conversations/([^/]+)\.db|presence/([^/]+)\.lock)$", os.readlink(fd))
            except OSError: continue
            if m: held.add(m.group(1) or m.group(2))
        if len(held) > 1:
            inner = {c for c, parent in agy_query("conversation_summaries.db", "select conversation_id, parent_conversation_id from conversation_summaries") if parent}
            held = held - inner or held
        if held: return sorted(held)
    return []

def find_antigravity():
    """agy's conversation log: the one its process has open; else, where that can't be seen, those of the terminal's
    folders written since it started, or (a conversation resumed from another folder) any, which the screen must confirm.
    A known one is followed (follow_known)."""
    held = [os.path.join(AGY, "brain", c, ".system_generated", "logs", "transcript_full.jsonl") for c in agy_open()]
    if len(held) == 1: return held[0] if os.path.exists(held[0]) else None
    logs = glob.glob(os.path.join(AGY, "brain", "*", ".system_generated", "logs", "transcript_full.jsonl"))
    if not held and A.known and A.offset > 0 and os.path.isfile(A.known):
        recent = written_since_start(logs)
        if recent and recent[0] == A.known: return A.known
    where, cwds = agy_workspaces(), [agy_folder(c) for c in candidate_cwds()]
    files = written_since_start([p for p in logs if where.get(p.split(os.sep)[-4]) in cwds])
    confirm = not files
    if confirm: files = written_since_start(logs)
    if not files: return None
    if held: files = [p for p in files if p in held] or files
    if A.known in files: return follow_known(files, log_texts(agy_text))
    return pick_session(files, log_texts(agy_text), confirm)

def agy_said(content):
    """The person's words in a step: inside <USER_REQUEST>, without agy's metadata after it."""
    m = re.search(r"(?s)<USER_REQUEST>\s*(.*)\s*</USER_REQUEST>", str(content or ""))
    return m.group(1).strip() if m else str(content or "")

def agy_text(line):
    o = loads(line) or {}
    if o.get("type") == "USER_INPUT": return agy_said(o.get("content"))
    return o.get("content") if o.get("type") == "PLANNER_RESPONSE" else None

def agy_call(name, args):
    a = args if isinstance(args, dict) else {}
    k = AGY_TOOLS.get(name, "other")
    path = a.get("Path") or a.get("TargetFile") or a.get("AbsolutePath") or a.get("DirectoryPath")
    if k == "shell":
        c = {"k": k, "d": short(a.get("CommandLine"), 400)}
        if a.get("toolSummary"): c["l"] = short(a.get("toolSummary"), 120)
        return c
    if k == "read": return {"k": k, "d": leaf(path)}
    if k == "edit": return {"k": k, "d": leaf(path), "n": 1}
    if k in ("search", "web"): return {"k": k, "d": short(a.get("Query") or a.get("SearchPattern") or a.get("Pattern") or a.get("Url") or path, 200)}
    if name == "update_steps":
        step = next((short(s.get("title"), 100) for s in (a.get("steps") or []) if isinstance(s, dict) and s.get("status") == "in_progress"), "")
        return {"k": k, "d": name, **({"l": step} if step else {})}
    if name == "invoke_subagent" and a.get("Role"): return {"k": "agent", "d": short(a.get("Role"), 80)}
    return {"k": k, "d": name}

def parse_antigravity(path):
    """Each step is a line: the person's (USER_INPUT), agy's reply and tool calls (PLANNER_RESPONSE), then each call's
    result in the steps after it (GENERIC), so call i of step s is answered by step s+1+i."""
    lines = read_tail(path)
    if not state["fresh"] and not lines: return
    meta = state["meta"]
    meta["mode"] = agy_mode()
    cid = path.split(os.sep)[-4]
    for key, value in (("window", agy_window(cid)), ("title", agy_title(cid))):
        if value: meta[key] = value
    for line in lines:
        if A.brief and '"PLANNER_RESPONSE"' not in line and '"CHECKPOINT"' not in line: continue
        o = loads(line)
        if not isinstance(o, dict): continue
        kind, step, at = o.get("type"), o.get("step_index"), iso_time(o.get("created_at"))
        if kind == "USER_INPUT":
            said = agy_said(o.get("content"))
            if said.strip() == "/compact": continue
            add_message("user", "", *placed_images(said))
            add_tick(at, prompt=True)
        elif kind == "PLANNER_RESPONSE":
            add_tick(at, mid=str(step), out=o.get("output_tokens"))
            add_message("assistant", "final", o.get("content"))
            for i, c in enumerate(o.get("tool_calls") or []):
                if isinstance(c, dict): add_call(agy_call(str(c.get("name", "")), c.get("args")), "s%s" % (int(step or 0) + 1 + i))
            model = str(o.get("model") or "")
            if model:
                meta["model"] = model
                effort = re.search(r"-(low|medium|high|xhigh)$", model)
                if effort: meta["effort"] = effort.group(1)
            used = int(o.get("input_tokens") or 0) + int(o.get("cache_read_tokens") or 0)
            if used: meta["context"] = used
        elif kind == "GENERIC":
            add_tick(at)
            set_output("s%s" % step, re.sub(r"(?m)\A(?:(?:Created|Completed) At: .*\n)+", "", str(o.get("content") or "")))
        elif kind == "CHECKPOINT":
            status = str(o.get("status") or "")
            if status and status != "DONE":
                meta["compacting"] = True
            else:
                pre = int(o.get("input_tokens") or 0) + int(o.get("cache_read_tokens") or 0)
                add_compact(pre=pre or None)
                meta["context"] = 0

def antigravity_start():
    """The model and effort a new agy session starts with: its settings.json's model ("Gemini 4 Hydrogen (High)"), as the
    log's ids write it (gemini-4-hydrogen-high), with that effort."""
    try:
        with open(os.path.join(AGY, "settings.json"), encoding="utf-8") as f: model = str(json.load(f).get("model") or "")
    except (OSError, ValueError, AttributeError): return {}
    m = re.match(r"^(.*?)\s*\((\w+)\)\s*$", model)
    name, effort = (m.group(1), m.group(2).lower()) if m else (model, None)
    slug = re.sub(r"[^a-z0-9.]+", "-", name.lower()).strip("-")
    return {"model": slug + ("-" + effort if effort else ""), "effort": effort} if slug else {}

READERS["antigravity"] = (find_antigravity, parse_antigravity)
STARTS["antigravity"] = antigravity_start
