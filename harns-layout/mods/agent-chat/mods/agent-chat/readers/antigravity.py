from urllib.parse import unquote

AGY = os.path.join(HOME, ".gemini", "antigravity-cli")
AGY_TOOLS = {"run_command": "shell", "read_file": "read", "view_file": "read", "write_file": "edit", "replace_file_content": "edit",
             "edit_file": "edit", "grep_search": "search", "find_by_name": "search", "list_dir": "search", "codebase_search": "search",
             "search_web": "web", "read_url_content": "web"}

def agy_folder(p):
    """A folder as compared: a file URI as a path (file:///C:/x as C:/x), normalized for this system."""
    p = str(p or "")
    if p.startswith("file://"): p = unquote(p[7:])
    if re.match(r"^/[A-Za-z]:", p): p = p[1:]
    return os.path.normcase(os.path.normpath(p)) if p else ""

def agy_workspaces():
    """Each conversation's folder, from agy's summaries (workspace_uris) and prompt history."""
    found = {}
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(os.path.join(AGY, "conversation_summaries.db"), safe="/:\\"), uri=True, timeout=2)
        for cid, uris in con.execute("select conversation_id, workspace_uris from conversation_summaries"):
            first = next(iter(u for u in (loads(uris) or []) if isinstance(u, str)), "") if isinstance(loads(uris), list) else ""
            if first.startswith("file://"): found[cid] = agy_folder(first)
    except sqlite3.Error: pass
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

def find_antigravity():
    """agy's conversation log: those of the terminal's folders written since it started, else (a conversation resumed
    from another folder) any, which the screen must confirm."""
    logs = glob.glob(os.path.join(AGY, "brain", "*", ".system_generated", "logs", "transcript_full.jsonl"))
    where, cwds = agy_workspaces(), [agy_folder(c) for c in candidate_cwds()]
    files = written_since_start([p for p in logs if where.get(p.split(os.sep)[-4]) in cwds])
    confirm = not files
    if confirm: files = written_since_start(logs)
    if not files: return None
    if A.known and files[0] == A.known: return A.known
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
    if k == "shell": return {"k": k, "d": short(a.get("CommandLine"), 400)}
    if k == "read": return {"k": k, "d": leaf(path)}
    if k == "edit": return {"k": k, "d": leaf(path), "n": 1}
    if k in ("search", "web"): return {"k": k, "d": short(a.get("Query") or a.get("SearchPattern") or a.get("Pattern") or a.get("Url") or path, 200)}
    return {"k": k, "d": name}

def parse_antigravity(path):
    """Each step is a line: the person's (USER_INPUT), agy's reply and tool calls (PLANNER_RESPONSE), then each call's
    result in the steps after it (GENERIC), so call i of step s is answered by step s+1+i."""
    meta = state["meta"]
    meta["mode"] = agy_mode()
    for line in read_tail(path):
        o = loads(line)
        if not isinstance(o, dict): continue
        kind, step, at = o.get("type"), o.get("step_index"), iso_time(o.get("created_at"))
        if kind == "USER_INPUT":
            add_message("user", "", *placed_images(agy_said(o.get("content"))))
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
            meta["context"] = int(o.get("input_tokens") or 0) + int(o.get("cache_read_tokens") or 0)
        elif kind == "GENERIC":
            add_tick(at)
            set_output("s%s" % step, re.sub(r"(?m)\A(?:(?:Created|Completed) At: .*\n)+", "", str(o.get("content") or "")))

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
