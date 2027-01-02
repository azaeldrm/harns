import glob, json, os, re, sys, types, zlib
from urllib.parse import quote

A = types.SimpleNamespace(
    app="", label="", pid=0, created=0, cwd="", known="", hint="", offset=0, screen="", peers=0,
    recorded="", leaf="", tail=24, entries=400, skills="", commands="", daemon="", brief=False,
)
_it = iter(sys.argv[1:])
for _t in _it:
    _k, _eq, _v = _t[2:].partition("=") if _t.startswith("--") else ("", "", "")
    if _k == "brief": A.brief = True
    elif _k and hasattr(A, _k):
        _v = _v if _eq else next(_it, None)
        if _v is not None: setattr(A, _k, int(_v) if isinstance(getattr(A, _k), int) else _v)
if not A.app: sys.exit(2)

HOME = os.path.expanduser("~")
ELLIPSIS = "\u2026"
MAX_ENTRIES = A.entries
TAIL = min(A.tail * 1024 * 1024, 512 * 1024) if A.brief else A.tail * 1024 * 1024
_TERMINAL_PIDS = None
out = []
entries = []
state = {"hint": "", "clipped": False, "fresh": True, "next": 0, "waiting": "", "need": "", "chain": None, "meta": {}}

def esc(s): return quote(str(s), safe="")
def emit(line): out.append(line)

def done(note):
    emit("PATH|"); emit("HINT|" + esc(state["hint"]))
    if state["meta"]: emit("META|" + esc(json.dumps(state["meta"], separators=(",", ":"))))
    emit("NOTE|" + esc(note)); flush(); sys.exit(0)

def flush(): sys.stdout.write("\n".join(out) + "\n")

def leaf(p):
    p = str(p or "").strip().rstrip("\\/")
    return re.split(r"[\\/]", p)[-1] if p else ""

def short(s, n):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s[:n] + ELLIPSIS if len(s) > n else s

def clip(s):
    s = str(s or "").replace("\r", "").rstrip()
    return s[:12000] + "\n" + ELLIPSIS if len(s) > 12000 else s

def add_message(role, phase, text, images=()):
    text = str(text or "").strip()
    if not text and not images: return
    if len(text) > 12000: text = text[:12000] + "\n" + ELLIPSIS
    e = {"kind": "message", "role": role, "phase": phase, "text": text}
    if images: e["images"] = [str(p or "") for p in images]
    entries.append(e)

def add_reasoning(text):
    text = str(text or "").strip()
    if not text: return
    if len(text) > 12000: text = text[:12000] + "\n" + ELLIPSIS
    entries.append({"kind": "reasoning", "text": text})

def add_call(call, cid): entries.append({"kind": "call", "id": cid or "", "call": call})

def add_compact(trigger="", pre=None, post=None):
    """A context compaction boundary in the conversation, with its trigger (manual/auto) and token counts when known."""
    e = {"kind": "compact"}
    if trigger in ("manual", "auto"): e["trigger"] = trigger
    if isinstance(pre, (int, float)) and pre > 0: e["pre"] = int(pre)
    if isinstance(post, (int, float)) and post > 0: e["post"] = int(post)
    entries.append(e)

def add_tick(at, prompt=False, mid=None, out=None):
    """A log line's time (epoch seconds), for the turn's numbers: the person's prompt, a tool's result, or a reply line with its id and output tokens."""
    if at is None: return
    e = {"kind": "tick", "at": round(at, 3)}
    if prompt: e["p"] = 1
    if mid: e["id"], e["out"] = mid, int(out or 0)
    entries.append(e)

def iso_time(text):
    from datetime import datetime
    try: return datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError): return None

def set_output(cid, text):
    if cid: entries.append({"kind": "out", "id": cid, "text": clip(text)})

PLACED = r'(?:herdr-core[\\/][^\\/"\s]+[\\/]files|files[\\/]new-chat)[\\/]'
PLACED_PATH = r'[^"\s]*' + PLACED + r'[^"\s]*\.(?:png|jpe?g|gif|webp)'
PLACED_QUOTED = r'[^"]*' + PLACED + r'[^"]*\.(?:png|jpe?g|gif|webp)'
PLACED_IMAGE = re.compile(r'<image\s+name=(\[Image #\d+\])\s+path="(%s)">(?:\s*</image>)?|@?"(%s)"|@?(%s)' % (PLACED_QUOTED, PLACED_QUOTED, PLACED_PATH), re.I)

def split_hc(text):
    """hc's <hc from="…"> wrapper, which `hc send` adds, apart from its message: (open, message, close); ("", text, "")
    when there's none. The wrapper is kept on the message the reader gives, so the chat can name the sender."""
    m = re.match(r'(?s)^\s*(<hc from="[^"]*"[^>]*>)(.*?)(</hc>)\s*$', text)
    return (m.group(1), m.group(2), m.group(3)) if m else ("", text, "")

def placed_images(text):
    """The images put here for the agent (`hc put`, place-image.py), however the harness wrote their paths, taken out of the text (inside hc's wrapper, which stays): (text, paths)."""
    paths, refs = [], []
    def take(m):
        paths.append(m.group(2) or m.group(3) or m.group(4))
        if m.group(1): refs.append(m.group(1))
        return ""
    opened, text, closed = split_hc(str(text or ""))
    text = PLACED_IMAGE.sub(take, text)
    for ref in refs: text = text.replace(ref, "")
    text = re.sub(r"[ \t]{2,}", " ", text).strip()
    return (opened + text + closed if opened else text), paths

def content_text(content):
    if isinstance(content, str): return content
    parts = []
    for c in content or []:
        if not isinstance(c, dict): continue
        if c.get("type") in ("text", "input_text", "output_text"): parts.append(str(c.get("text", "")))
        elif c.get("type") == "image": parts.append("[Image]")
    return "\n".join(parts)

def read_tail(path):
    """The complete lines from --offset on (or, fresh, the last 24 MB)."""
    with open(path, "rb") as f:
        f.seek(0, os.SEEK_END)
        length = f.tell()
        state["fresh"] = A.offset <= 0 or A.offset > length or path != A.known
        start = max(0, length - TAIL) if state["fresh"] else A.offset
        state["clipped"] = state["fresh"] and start > 0
        f.seek(start)
        data = f.read(length - start)
    end = data.rfind(b"\n")
    if end < 0:
        state["next"] = start
        return []
    state["next"] = start + end + 1
    lines = data[:end + 1].decode("utf-8", "replace").split("\n")
    return lines[1:] if state["clipped"] else lines

def row_marks(rows, a, b):
    """For read_rows: the fingerprints (count, checksum) of `rows`, (position, row) in order, up to positions a and b."""
    n, crc, marks = 0, 0, {}
    for at, row in rows:
        for upto in (a, b):
            if upto not in marks and at > upto: marks[upto] = "%d.%08x" % (n, crc)
        n += 1
        crc = zlib.crc32(repr(row).encode("utf-8", "replace"), crc)
    return [marks.get(upto, "%d.%08x" % (n, crc)) for upto in (a, b)]

def db_open(path, probe=None):
    """Opens a SQLite database read-only, optionally probing a query; None when unavailable."""
    import sqlite3
    try:
        con = sqlite3.connect("file:%s?mode=ro" % quote(path, safe="/:\\"), uri=True, timeout=2)
        if probe: con.execute(probe)
        return con
    except sqlite3.Error: return None

def db_watermark(db):
    """Cheap binary watermark of a SQLite file and its WAL (first 32 bytes include the change counter at 24..28 and WAL
    salt, plus trailing 32 WAL bytes), catching any committed transaction without scanning tables."""
    m = []
    for p in (db, db + "-wal"):
        try:
            st = os.stat(p)
            if p != db and not st.st_size: continue
            with open(p, "rb") as f:
                b = f.read(32)
                if p != db and st.st_size > 32: f.seek(st.st_size - 32); b += f.read(32)
            m.append("%d.%d.%08x" % (st.st_size, st.st_mtime_ns, zlib.crc32(b)))
        except OSError:
            if p == db: return ""
    return "/".join(m)

def read_rows(path, newest, marks, watermark=""):
    """read_tail for database rows (Hermes, OpenCode): the row to read after (0: start over). --offset is the last row
    given; HINT its fingerprint (and optional DB watermark prefix), so idle polls skip full-table CRC32 while any
    in-place write still triggers verification and starts over."""
    wm, sep, prev = A.hint.partition("~")
    if watermark and sep and path == A.known and 0 < A.offset == newest and wm == watermark:
        state["fresh"], state["next"], state["hint"] = False, newest, A.hint
        return newest
    was, now = marks(A.offset, newest)
    state["fresh"] = A.offset <= 0 or A.offset > newest or path != A.known or was != (prev if sep else A.hint)
    state["next"], state["hint"] = newest, (watermark + "~" + now) if watermark else now
    return 0 if state["fresh"] else A.offset

def loads(line):
    try: return json.loads(line)
    except ValueError: return None

def windows_parents():
    """pid -> parent pid from Windows' process list, which has no /proc or ps."""
    import ctypes
    from ctypes import wintypes as w
    class Entry(ctypes.Structure):
        _fields_ = [("dwSize", w.DWORD), ("cntUsage", w.DWORD), ("th32ProcessID", w.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", w.DWORD), ("cntThreads", w.DWORD),
                    ("th32ParentProcessID", w.DWORD), ("pcPriClassBase", w.LONG), ("dwFlags", w.DWORD),
                    ("szExeFile", w.WCHAR * 260)]
    k, P, parents = ctypes.WinDLL("kernel32"), ctypes.POINTER(Entry), {}
    k.CreateToolhelp32Snapshot.restype, k.CreateToolhelp32Snapshot.argtypes = w.HANDLE, [w.DWORD, w.DWORD]
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = [w.HANDLE, P]
    k.CloseHandle.argtypes = [w.HANDLE]
    snap = k.CreateToolhelp32Snapshot(2, 0)
    if snap in (None, w.HANDLE(-1).value): return parents
    e = Entry(dwSize=ctypes.sizeof(Entry))
    more = k.Process32FirstW(snap, ctypes.byref(e))
    while more:
        parents[e.th32ProcessID] = e.th32ParentProcessID
        more = k.Process32NextW(snap, ctypes.byref(e))
    k.CloseHandle(snap)
    return parents

def parent_map():
    """pid -> parent pid: /proc on Linux, kernel32 on Windows, ps elsewhere."""
    parents = {}
    if os.name == "nt":
        try: return windows_parents()
        except Exception: return parents
    if os.path.isdir("/proc"):
        for d in os.listdir("/proc"):
            if not d.isdigit(): continue
            try:
                with open("/proc/%s/stat" % d) as f: stat = f.read()
                parents[int(d)] = int(stat[stat.rindex(")") + 2:].split()[1])
            except (OSError, ValueError, IndexError): pass
        return parents
    try:
        import subprocess
        for line in subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True).stdout.splitlines():
            a = line.split()
            if len(a) == 2: parents[int(a[0])] = int(a[1])
    except Exception: pass
    return parents

def terminal_pids():
    """The terminal's process and everything under it, nearest first (cached per reader run)."""
    global _TERMINAL_PIDS
    if not A.pid: return []
    if _TERMINAL_PIDS is not None: return _TERMINAL_PIDS
    children = {}
    for pid, ppid in parent_map().items(): children.setdefault(ppid, []).append(pid)
    todo, seen = [A.pid], []
    while todo and len(seen) < 200:
        pid = todo.pop(0)
        if pid in seen: continue
        seen.append(pid)
        todo.extend(children.get(pid, []))
    _TERMINAL_PIDS = seen
    return seen

def command_lines():
    """The command lines running in the terminal: /proc on Linux, ps elsewhere."""
    lines = []
    for pid in terminal_pids():
        try:
            if os.path.isdir("/proc"):
                with open("/proc/%d/cmdline" % pid, "rb") as f: lines.append(f.read().replace(b"\0", b" ").decode("utf-8", "replace"))
            else:
                import subprocess
                lines.append(subprocess.run(["ps", "-o", "args=", "-p", str(pid)], capture_output=True, text=True).stdout)
        except Exception: pass
    return lines

def candidate_cwds():
    """The working folders of the processes running in the terminal, read from /proc."""
    cwds = []
    if A.pid and os.path.isdir("/proc"):
        for pid in terminal_pids():
            try:
                cwd = os.readlink("/proc/%d/cwd" % pid)
                if cwd not in cwds: cwds.append(cwd)
            except OSError: pass
    return cwds or ([A.cwd] if A.cwd else [])

def belongs(pid):
    """Whether a process is the terminal's own or one of its descendants."""
    parents = None
    for _ in range(9):
        if not pid: return False
        if pid == A.pid: return True
        if os.path.isdir("/proc"):
            try:
                with open("/proc/%d/stat" % pid) as f: stat = f.read()
                pid = int(stat[stat.rindex(")") + 2:].split()[1])
            except (OSError, ValueError, IndexError): return False
        else:
            parents = parents if parents is not None else parent_map()
            pid = parents.get(pid, 0)
    return False

def words_of(text):
    """Lower-case words only, so markdown, wrapping and terminal drawing don't matter."""
    return " ".join(re.sub(r"[^0-9A-Za-z]+", " ", text).lower().split())

def last_texts(path, text_of, count=3):
    """The last `count` message texts in a log's final 256 KB; `text_of(line)` gives a line's text, or None."""
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 262144))
            lines = f.read().decode("utf-8", "replace").split("\n")
    except OSError: return []
    texts = []
    for line in reversed(lines):
        text = text_of(line)
        if text and text.strip(): texts.append(text)
        if len(texts) >= count: break
    return texts

def any_shown(texts, screen):
    """Whether one of these messages shows on the screen (words_of it): its first or last six words, hc's wrapper left
    out (every message one terminal sends starts with the same one)."""
    for text in texts:
        w = words_of(split_hc(text)[1]).split()
        if len(w) < 3: continue
        for part in (w[:6], w[-6:]):
            if " ".join(part) in screen: return True
    return False

def written_since_start(paths):
    """The files written to since the agent started (10 s of slack), newest first. A conversation resumed inside the
    agent is written on in its own old log, so what was written since, not what started since, is this terminal's."""
    since = A.created / 1000 - 10
    found = []
    for p in paths:
        try: t = os.path.getmtime(p)
        except OSError: continue
        if t >= since: found.append((t, p))
    return [p for _, p in sorted(found, reverse=True)]

def pick_session(candidates, texts_of, confirm=False):
    """This terminal's session among `candidates` (newest first), or None while that can't be told.
    The only candidate is it, unless other agents of the same program run on this machine (A.peers) or `confirm` (the
    candidates come from outside the terminal's folders, where any program's session could be). Otherwise it's the one whose
    last messages (`texts_of(candidate)`) the terminal's screen shows: the reader asks for the screen first (NEED|screen)."""
    if not candidates: return None
    if len(candidates) == 1 and not A.peers and not confirm: return candidates[0]
    if not A.screen:
        state["need"] = "screen"
        return None
    return shown_session(candidates, texts_of)

def shown_session(candidates, texts_of, known=None):
    """The first of `candidates` with a message on the screen that none of the others, nor `known`, has among its last:
    one note sent to several sessions shows on each one's screen, so it tells none of them apart."""
    screen = words_of(A.screen)
    said = {c: {words_of(split_hc(t)[1]): t for t in texts_of(c)} for c in [*candidates, *([known] if known else [])]}
    counts = {}
    for texts in said.values():
        for words in texts: counts[words] = counts.get(words, 0) + 1
    return next((c for c in candidates if any_shown([t for words, t in said[c].items() if counts[words] == 1], screen)), None)

def follow_known(paths, texts_of):
    """The known session (A.known, among `paths`, newest first) while it's the newest. With a newer one (often another
    terminal's or program's), it's kept and read while the screen is asked for, then the newer one this screen shows,
    if any: a /new, /clear or /resume in this terminal."""
    newer = paths[:paths.index(A.known)]
    if not newer: return A.known
    if not A.screen:
        state["need"] = "screen"
        return A.known
    return shown_session(newer, texts_of, A.known) or A.known

def log_texts(text_of):
    """texts_of for pick_session over log files: their last messages, `text_of(line)` giving a line's text."""
    return lambda path: last_texts(path, text_of)

def iso_ms(s):
    t = iso_time(s)
    return t * 1000 if t is not None else None

READERS = {}
DAEMONS = {}
STARTS = {}
ROOT_VARS = {}
WHERE = {}
SKILL_LOGS = {}

def log_lines(path, marker):
    """The lines holding `marker` near a session log's start and end, where harnesses list what's available."""
    try:
        with open(path, "rb") as f:
            size = os.fstat(f.fileno()).st_size
            for span in (1 << 20, 8 << 20):
                f.seek(0); head = f.read(span)
                f.seek(max(span, size - span)); tail = f.read() if size > span else b""
                found = [l.decode("utf-8", "replace") for c in (head, tail) for l in c.split(b"\n") if marker in l]
                if found or size <= span * 2: return found
    except OSError: pass
    return []

def runs_from_start():
    """What a session with no messages yet starts with, by the harness's own settings (STARTS[app]), as META's `start`:
    apart from what its log says, so a default never stands in for what the session really runs with (lineMeta)."""
    if A.app not in STARTS: return
    try: found = {k: v for k, v in (STARTS[A.app]() or {}).items() if v}
    except Exception: return
    if found: state["meta"]["start"] = found

def user_roots(paths):
    """A harness's personal folders as paths here: `~` expanded, `{name}` replaced by each folder ROOT_VARS gives for it.
    ROOT_VARS holds the folders found when read rather than fixed (Hermes's home: $HERMES_HOME, ~/.hermes or a
    container's): `{name}/rest` in a harness's folder list stands for rest under each folder ROOT_VARS[name]() gives."""
    roots = []
    for r in paths or []:
        m = re.match(r"^\{(\w+)\}(.*)$", r)
        if not m: roots.append(os.path.expanduser(r)); continue
        for base in (ROOT_VARS[m.group(1)]() if m.group(1) in ROOT_VARS else []): roots.append(base + m.group(2))
    return roots

def daemon_run(text):
    """One request to the agent's daemon (DAEMONS[A.app], by the request's op), its answer printed as a DAEMON line."""
    try:
        req = json.loads(text)
        out = DAEMONS[A.app][req["op"]](req)
    except Exception as e:
        out = {"error": "%s: %s" % (type(e).__name__, e)}
    print("DAEMON|" + esc(json.dumps(out, separators=(",", ":"))))
