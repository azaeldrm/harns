SKILL_LOGS = {}
SKILLS_MOST = 500

def frontmatter(path):
    """The fields a SKILL.md's frontmatter gives as text, block scalars folded into one line."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read(16384)
    except OSError:
        return {}
    m = re.match(r"(?s)\A---\r?\n(.*?)\r?\n---", text)
    fields, key = {}, None
    for line in (m.group(1).splitlines() if m else []):
        top = re.match(r"^([A-Za-z][\w-]*):\s*(.*)$", line)
        if top:
            key, value = top.group(1), top.group(2).strip()
            fields[key] = "" if value in (">", "|", ">-", "|-", ">+", "|+") else value.strip("\"'")
        elif key and line[:1] in (" ", "\t"):
            fields[key] = (fields[key] + " " + line.strip()).strip()
    return fields

def skill_files(root, skip):
    """Every SKILL.md under a skills folder, its links followed; a skill's own subfolders aren't searched."""
    top = root.count(os.sep)
    for at, dirs, files in os.walk(root, followlinks=True):
        if "SKILL.md" in files:
            dirs[:] = []
            yield at
            continue
        dirs[:] = [d for d in dirs if d not in skip and (d == ".system" or not d.startswith(".")) and at.count(os.sep) - top < 4]

_PROJECT_FOLDERS = None

def project_folders():
    """The terminal's folders and those above them, stopping below the home folder, whose skills are the person's own."""
    global _PROJECT_FOLDERS
    if _PROJECT_FOLDERS is not None: return _PROJECT_FOLDERS
    seen = []
    for cwd in candidate_cwds():
        at = os.path.abspath(cwd)
        while at != HOME and at not in seen:
            seen.append(at)
            up = os.path.dirname(at)
            if up == at: break
            at = up
    _PROJECT_FOLDERS = seen
    return seen

def scan_skills(spec):
    """The skills in the harness's folders as (name, description, source: project or personal), a project's winning over the person's own."""
    skip, found = set(spec.get("skip") or []), {}
    roots = [(os.path.join(cwd, r), "project") for cwd in project_folders() for r in spec.get("project") or []]
    roots += [(r, "personal") for r in user_roots(spec.get("user"))]
    for root, source in roots:
        for at in skill_files(root, skip):
            fields = frontmatter(os.path.join(at, "SKILL.md"))
            name = fields.get("name") or os.path.basename(at)
            if str(fields.get("user-invocable", "")).lower() == "false" or name in found: continue
            found[name] = (name, fields.get("description", ""), source)
            if len(found) >= SKILLS_MOST: return list(found.values())
    return list(found.values())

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

def md_files(root, nest):
    """A commands folder's .md files as (path, name): its own only, or with `nest` its subfolders' too, joined by it."""
    if not os.path.isdir(root): return
    top = root.count(os.sep)
    for at, dirs, files in os.walk(root, followlinks=True):
        dirs[:] = sorted(d for d in dirs if nest and not d.startswith(".") and at.count(os.sep) - top < 3)
        for f in sorted(files):
            if f.endswith(".md"):
                rel = os.path.relpath(os.path.join(at, f[:-3]), root)
                yield os.path.join(at, f), rel.replace(os.sep, nest or "")
        if not nest: return

def body_line(path):
    """A command file's first line of text past its frontmatter, which harnesses show when it has no description."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read(8192)
    except OSError:
        return ""
    text = re.sub(r"(?s)\A---\r?\n.*?\r?\n---\r?\n?", "", text)
    return next((l.strip().lstrip("#").strip() for l in text.splitlines() if l.strip()), "")

def code_files(root):
    """An extensions folder's TypeScript and JavaScript files, its packages' dependencies left out."""
    if not os.path.isdir(root): return
    top = root.count(os.sep)
    for at, dirs, files in os.walk(root, followlinks=True):
        dirs[:] = [d for d in dirs if d != "node_modules" and not d.startswith(".") and at.count(os.sep) - top < 3]
        for f in files:
            if f.endswith((".ts", ".js", ".mjs")) and not f.endswith(".d.ts"): yield os.path.join(at, f)

def registered_commands(path):
    """The commands an extension registers in its source (`registerCommand("name", { description: "…" })`)."""
    try:
        if os.path.getsize(path) > 512 * 1024: return []
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read()
    except OSError:
        return []
    found = []
    for m in re.finditer(r"registerCommand\(\s*([\"'`])([\w:./-]+)\1", text):
        d = re.search(r"description:\s*([\"'`])((?:(?!\1).)*)\1", text[m.end():m.end() + 600])
        found.append((m.group(2), d.group(2) if d else ""))
    return found

def config_commands(path, key):
    """The commands a harness's config file defines under `key` ({name: {description, …}}), comment lines allowed."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            text = "\n".join(l for l in f.read(262144).splitlines() if not l.lstrip().startswith("//"))
    except OSError:
        return []
    data = loads(text)
    table = data.get(key) if isinstance(data, dict) else None
    if not isinstance(table, dict): return []
    return [(n, str(v.get("description", "")) if isinstance(v, dict) else "") for n, v in table.items()]

def scan_commands(spec):
    """The commands a project or the person added to the harness, as (name, description, source), a project's first."""
    found, prefix, nest = {}, spec.get("prefix") or "", spec.get("nest")
    def add(name, desc, source):
        name = prefix + name
        if name not in found and len(found) < SKILLS_MOST: found[name] = (name, desc, source)
    def places(kind):
        return [(os.path.join(cwd, r), "project") for cwd in project_folders() for r in (kind.get("project") or [])] + \
               [(r, "personal") for r in user_roots(kind.get("user"))]
    for root, source in places(spec):
        for path, name in md_files(root, nest):
            add(name, frontmatter(path).get("description") or body_line(path), source)
    for root, source in places(spec.get("extensions") or {}):
        for path in code_files(root):
            for name, desc in registered_commands(path): add(name, desc, source)
    config = spec.get("config") or {}
    for path, source in places(config):
        for name, desc in config_commands(path, config.get("key", "command")): add(name, desc, source)
    return list(found.values())

def emit_skills():
    """Writes the harness's skills (what its own log lists, then its folders' others) and the commands added to it, then
    where it runs when that changes what it can do: WHERE[app]() gives tags as W lines, e.g. "container" for a Hermes
    in a container, whose commands needing this machine's audio or clipboard can't work."""
    if A.skills:
        spec = loads(A.skills) or {}
        listed = SKILL_LOGS[A.app](A.known) if A.app in SKILL_LOGS and A.known else []
        scanned = scan_skills(spec)
        sources = {n: s for n, _, s in scanned}
        names = {n for n, _, _ in listed}
        for name, desc, source in [(n, d, sources.get(n, "built-in")) for n, d, _ in listed] + [s for s in scanned if s[0] not in names]:
            emit("S|" + esc(name) + "|" + esc(short(desc, 240)) + "|" + esc(source))
    if A.commands:
        for name, desc, source in scan_commands(loads(A.commands) or {}):
            emit("C|" + esc(name) + "|" + esc(short(desc, 240)) + "|" + esc(source))
    for tag in WHERE[A.app]() if A.app in WHERE else []:
        emit("W|" + esc(tag))
    flush()
