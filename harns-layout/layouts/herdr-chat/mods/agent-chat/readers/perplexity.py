def pplx_base():
    """The folder Perplexity keeps its state in: PPLX_HOME replaces home, so state sits under PPLX_HOME/.perplexity."""
    root = os.environ.get("PPLX_HOME")
    return os.path.join(root, ".perplexity") if root else os.path.join(HOME, ".perplexity")

def pplx_runtime():
    """The CLI's runtime folder for local sessions."""
    return os.path.join(pplx_base(), "computer", "runtime", "prod")

def pplx_json(path):
    """A JSON file read into a dict, or None when it's missing or not a JSON object."""
    try:
        with open(path, encoding="utf-8") as f: d = json.load(f)
    except (OSError, ValueError): return None
    return d if isinstance(d, dict) else None

_PPLX_TITLES = None

def pplx_titles():
    """Session id -> the session file's record (title, cwd, status), from sessions/<pid>.json and live/<id>.json, read once per run."""
    global _PPLX_TITLES
    if _PPLX_TITLES is not None: return _PPLX_TITLES
    rt, found = pplx_runtime(), {}
    for p in glob.glob(os.path.join(rt, "sessions", "*.json")):
        d = pplx_json(p)
        sid = str((d or {}).get("sessionId") or "")
        if sid: found[sid] = d
    _PPLX_TITLES = found
    return found

_PPLX_FOLDERS = {}

def pplx_folder(path):
    """The folder recorded in a transcript's opening session line (normalized), or "" when it can't be read."""
    if path in _PPLX_FOLDERS: return _PPLX_FOLDERS[path]
    first = b""
    try:
        with open(path, "rb") as f: first = f.readline()
    except OSError: pass
    o = loads(first.decode("utf-8", "replace"))
    folder = os.path.normpath(str(o["folder"])) if isinstance(o, dict) and o.get("type") == "session" and o.get("folder") else ""
    _PPLX_FOLDERS[path] = folder
    return folder

def pplx_text(line):
    """A transcript line's message text for screen matching: the person's prompt or the model's answer."""
    o = loads(line)
    it = o.get("item") if isinstance(o, dict) and o.get("type") == "item" else None
    if not isinstance(it, dict): return None
    if it.get("kind") == "user_message": return str(it.get("text") or "")
    if it.get("kind") == "answer_markdown": return str(it.get("markdown") or "")
    return None

def pplx_call(it):
    """The chat's tool-call shape for a transcript step: the tool name becomes a kind and its title a short label."""
    name = str(it.get("tool_name") or "")
    title = re.sub(r"^(Running|Reading|Writing to|Edited|Loading skill) ", "", str(it.get("title") or "").strip()) or name or "tool"
    k = "shell" if name == "bash" else "read" if name == "read" else "edit" if name in ("write", "edit") else "search" if name == "memory_search" else "web" if name in ("search_web", "fetch_url") or name.startswith("browser_") else "other"
    c = {"k": k, "d": short("memory" if name == "memory_search" else title, 400 if k == "shell" else 100 if k == "other" else 200)}
    if k == "edit": c["n"] = 1
    return c

def pplx_cache_file(path):
    """The cache file for what has been shown from one transcript: small, per transcript, under ~/.cache/harns."""
    key = "%08x%x" % (zlib.crc32(path.encode("utf-8")), len(path))
    return os.path.join(HOME, ".cache", "harns", "perplexity", key + ".json")

def pplx_cache_write(path, offset, seen, pending):
    """Save the read state atomically (temp file then replace); a cache that can't be written is skipped silently."""
    p = pplx_cache_file(path)
    tmp = "%s.%d.tmp" % (p, os.getpid())
    try:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"path": path, "offset": offset, "seen": seen, "pending": {k: list(v) for k, v in pending.items()}}, f)
        os.replace(tmp, p)
    except OSError: pass

def find_perplexity():
    """This terminal's Perplexity transcript. The CLI writes sessions/<pid>.json naming the session its process runs, so a
    descendant process names the transcript outright; otherwise the session written since the terminal opened with the
    terminal's folder, confirmed against the screen when other sessions could be the one."""
    rt = pplx_runtime()
    tdir = os.path.join(rt, "transcripts")
    for pid in terminal_pids():
        d = pplx_json(os.path.join(rt, "sessions", "%d.json" % pid))
        sid = str((d or {}).get("sessionId") or "")
        p = os.path.join(tdir, sid + ".jsonl")
        if sid and os.path.isfile(p): return p
    known = A.known if A.known and os.path.isfile(A.known) else ""
    files = written_since_start(glob.glob(os.path.join(tdir, "*.jsonl")))
    if not files: return known or None
    newer = files[:files.index(known)] if known in files else files
    cwds = {os.path.normpath(c) for c in candidate_cwds() if c}
    same = [p for p in files if pplx_folder(p) in cwds]
    paths = same or files
    if known in paths: return follow_known(paths, log_texts(pplx_text))
    if known:
        if not newer: return known
        if not A.screen:
            state["need"] = "screen"
            return known
        return shown_session(newer, log_texts(pplx_text), known) or known
    return pick_session(paths, log_texts(pplx_text), not same)

def parse_perplexity(path):
    """Emit a Perplexity transcript's prompts, notes, answers, tool steps, compactions and subagents in order. The log
    repeats items as they change (a step pending then done, an answer rewritten while streaming), so shown ids are kept
    in a per-transcript cache, and an answer is shown only once its turn has ended."""
    meta = state["meta"]
    sid = os.path.basename(path).removesuffix(".jsonl")
    info = pplx_titles().get(sid) or {}
    if info.get("title"): meta["title"] = short(info["title"], 200)
    if A.brief: return
    resuming = A.known == path and A.offset > 0
    cache = pplx_json(pplx_cache_file(path)) if resuming else None
    if not (cache and cache.get("path") == path and cache.get("offset") == A.offset): cache = None
    if resuming and cache is None:
        A.offset, A.known = 0, path
    lines = read_tail(path)
    fresh = state["fresh"]
    seen = {} if fresh else {str(k): int(v) for k, v in (cache or {}).get("seen", {}).items()}
    pending = {}
    if not fresh:
        for k, v in (cache or {}).get("pending", {}).items():
            if isinstance(v, list) and len(v) == 2:
                pending[str(k)] = (str(v[0]), v[1] if isinstance(v[1], (int, float)) else None)
    items, order, settled = {}, [], set()
    def note(iid, it):
        if iid not in items: order.append(iid)
        items[iid] = it
    for line in lines:
        o = loads(line)
        if not isinstance(o, dict): continue
        t = o.get("type")
        if t == "item":
            it = o.get("item")
            if not isinstance(it, dict): continue
            iid = str(it.get("id") or "")
            if not iid: continue
            if it.get("kind") == "answer_markdown" and iid not in seen:
                pending[iid] = (str(it.get("markdown") or ""), iso_time(o.get("ts")))
            note(iid, it)
        elif t == "turn" and o.get("ended"):
            for pid in pending:
                if pid not in seen:
                    settled.add(pid)
                    if pid not in items: order.append(pid)
    for iid in order:
        it = items.get(iid)
        if it is None:
            if iid in settled:
                text, at = pending.get(iid, ("", None))
                add_message("assistant", "final", text)
                add_tick(at, mid=iid)
                seen[iid] = 0
                pending.pop(iid, None)
            continue
        k = it.get("kind")
        if k != "step" and iid in seen: continue
        if k == "user_message":
            text, images = placed_images(it.get("text"))
            add_message("user", "", text, images)
            add_tick(iso_time(it.get("created_at")), prompt=True)
            seen[iid] = 0
        elif k == "note":
            md = str(it.get("markdown") or "").strip()
            if md:
                add_message("assistant", "note", md)
                seen[iid] = 0
        elif k == "answer_markdown":
            if iid not in settled: continue
            text, at = pending.get(iid, (str(it.get("markdown") or ""), None))
            add_message("assistant", "final", text)
            add_tick(at, mid=iid)
            seen[iid] = 0
            pending.pop(iid, None)
        elif k == "user_response":
            parts = []
            for e in it.get("entries") or []:
                if not isinstance(e, dict): continue
                q, a = str(e.get("question") or "").strip(), str(e.get("answer") or "").strip()
                if q and a: parts.append(q + "\n" + a)
                elif a: parts.append(a)
            if parts:
                add_message("user", "", "\n\n".join(parts))
                seen[iid] = 0
        elif k == "step":
            name = str(it.get("tool_name") or "")
            status = str(it.get("status") or "")
            done = status in ("completed", "failed")
            if not name:
                if done and iid not in seen and str(it.get("title") or "").strip():
                    add_reasoning(str(it["title"]).strip())
                    seen[iid] = 0
                continue
            if name == "request_user_input": continue
            if name == "compact_context":
                if done:
                    add_compact("auto")
                    meta["compacting"] = False
                    seen[iid] = 0
                elif status in ("pending", "waiting", "running"):
                    meta["compacting"] = True
                continue
            if iid not in seen:
                add_call(pplx_call(it), iid)
                seen[iid] = 0 if done else 1
            elif seen[iid] == 1 and done:
                set_output(iid, "")
                seen[iid] = 0
        elif k == "subagent":
            add_call({"k": "agent", "d": short(it.get("title") or "subagent", 80)}, iid)
            seen[iid] = 0
        elif k == "notice":
            if str(it.get("level") or "") == "error" and it.get("message"):
                add_message("assistant", "final", "Perplexity reported an error: " + str(it.get("message")).strip())
            seen[iid] = 0
    pplx_cache_write(path, state["next"], seen, pending)

READERS["perplexity"] = (find_perplexity, parse_perplexity)
