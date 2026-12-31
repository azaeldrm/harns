import json, os, subprocess, sys, tempfile, time, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

def line(seq, kind, **kw):
    """One transcript line: the shared envelope (v, seq, ts, type plus task) around the given fields."""
    return json.dumps({"v": 1, "seq": seq, "ts": kw.pop("ts", "2026-12-30T00:00:%02d.000000Z" % (seq % 60)), "task": "t", "type": kind, **kw}, separators=(",", ":"))

def item(seq, iid, **kw):
    return line(seq, "item", item={"id": iid, **kw})

def turn_item(seq, turn, ended):
    return line(seq, "turn", turn=turn, index=0, items=[], ended=ended)

def read(home, cwd, created, known="", offset="", hint="", screen="", env_extra=None):
    """The reader's tagged output for a Perplexity terminal, as (tag, unquoted fields) pairs."""
    args = [sys.executable, "-I", str(reader), "--app", "perplexity", "--label", "Perplexity", "--created", str(created), "--cwd", cwd]
    if known: args += ["--known", known]
    if offset: args += ["--offset", str(offset), "--hint", hint]
    if screen: args += ["--screen", screen]
    env = {**os.environ, "HOME": home, **(env_extra or {})}
    out = subprocess.run(args, capture_output=True, text=True, check=True, env=env).stdout
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]

def field(o, tag): return next((f[0] for t, f in o if t == tag), None)
def meta(o):
    m = field(o, "META")
    return json.loads(m) if m else {}
def rows(o): return [(t, f) for t, f in o if t in ("M", "C", "O", "E")]
def tags(o, name): return [t for t, f in o if t == name]

home = tempfile.mkdtemp()
rt = os.path.join(home, ".perplexity", "computer", "runtime", "prod")
tdir = os.path.join(rt, "transcripts")
os.makedirs(tdir); os.makedirs(os.path.join(rt, "sessions"))
sid = "11111111-2222-3333-4444-555555555555"
path = os.path.join(tdir, sid + ".jsonl")
with open(os.path.join(rt, "sessions", "999.json"), "w") as f:
    json.dump({"sessionId": sid, "cwd": "/work", "status": "working", "title": "Test chat"}, f)
with open(path, "w") as f:
    for l in [
        json.dumps({"v": 1, "seq": 0, "ts": "2026-12-30T00:00:00Z", "type": "session", "task": "t", "folder": "/work", "mode": "computer"}),
        item(1, "t1/user", kind="user_message", text="hello there", attachments=[], created_at="2026-12-30T00:00:01Z"),
        item(2, "t1/note:aa", kind="note", markdown="working on it"),
        item(3, "t1/workflow_root/s:1", kind="step", title="Running ls -la", tool_name="bash", status="pending"),
        item(4, "t1/workflow_root/s:1", kind="step", title="Running ls -la", tool_name="bash", status="completed"),
        item(5, "t1/workflow_root/s:2", kind="step", title="Reading src/app.js", tool_name="read", status="completed"),
        item(6, "t1/workflow_root/s:3", kind="step", title="Running sleep 1", tool_name="bash", status="pending"),
        item(7, "t1/workflow_root/s:9", kind="step", title="Thinking", tool_name=None, status="completed"),
        item(8, "t1/answer", kind="answer_markdown", markdown="Part"),
        item(9, "t1/answer", kind="answer_markdown", markdown="Final answer."),
        turn_item(10, "t1", True),
    ]: f.write(l + "\n")
now = time.time()
created = int(now * 1000) - 60000
out = read(home, "/work", created)
check("the transcript of the terminal's folder is found", field(out, "PATH"), path)
check("a first read starts over", tags(out, "RESET"), ["RESET"])
check("the session's title comes through as meta", meta(out).get("title"), "Test chat")
check("prompt, note, early tool steps and only the settled answer show, in order, each once", rows(out), [
    ("M", ["user", "", "hello there"]),
    ("M", ["assistant", "note", "working on it"]),
    ("C", ["t1/workflow_root/s:1", json.dumps({"k": "shell", "d": "ls -la"}, separators=(",", ":"))]),
    ("C", ["t1/workflow_root/s:2", json.dumps({"k": "read", "d": "src/app.js"}, separators=(",", ":"))]),
    ("C", ["t1/workflow_root/s:3", json.dumps({"k": "shell", "d": "sleep 1"}, separators=(",", ":"))]),
    ("M", ["assistant", "final", "Final answer."]),
])

def again(o, screen=""):
    return read(home, "/work", created, known=field(o, "PATH"), offset=field(o, "OFFSET"), hint=field(o, "HINT"), screen=screen)

quiet = again(out)
check("an idle session gives nothing again and doesn't start over", (rows(quiet), tags(quiet, "RESET")), ([], []))

def append(lines):
    with open(path, "a") as f:
        for l in lines: f.write(l + "\n")

append([
    item(11, "t2/user", kind="user_message", text="second question", attachments=[], created_at="2026-12-30T00:01:01Z"),
    item(12, "t2/answer", kind="answer_markdown", markdown="Second part"),
])
streamed = again(quiet)
check("a prompt shows while its answer is still streaming", rows(streamed), [("M", ["user", "", "second question"])])

append([
    item(13, "t2/answer", kind="answer_markdown", markdown="Second final."),
    turn_item(14, "t2", True),
    item(15, "t2/workflow_root/s:4", kind="step", title="Writing to notes.md", tool_name="write", status="completed"),
    item(16, "t1/workflow_root/s:3", kind="step", title="Running sleep 1", tool_name="bash", status="completed"),
])
done = again(streamed)
check("the finished answer and later steps show, a pending step closing without repeating its call", rows(done), [
    ("M", ["assistant", "final", "Second final."]),
    ("C", ["t2/workflow_root/s:4", json.dumps({"k": "edit", "d": "notes.md", "n": 1}, separators=(",", ":"))]),
    ("O", ["t1/workflow_root/s:3", ""]),
])
check("a step repeated as done is not shown twice", again(done) and rows(again(done)), [])

append([item(17, "t3/workflow_root/s:5", kind="step", title="Compacted context", tool_name="compact_context", status="pending")])
compacting = again(done)
check("a running compaction is flagged in meta", (meta(compacting).get("compacting"), rows(compacting)), (True, []))
append([item(18, "t3/workflow_root/s:5", kind="step", title="Compacted context", tool_name="compact_context", status="completed")])
compacted = again(compacting)
check("a finished compaction becomes a divider and clears the flag", (meta(compacted).get("compacting"), [f for t, f in compacted if t == "E"]), (False, [["compact", json.dumps({"trigger": "auto"}, separators=(",", ":"))]]))

append([
    item(19, "t4/workflow_root/s:6", kind="step", title="Weighing opt\u2026", tool_name=None, status="pending"),
])
thinking = again(compacted)
check("a thought still streaming is not shown yet", [f for tg, f in thinking if tg == "R"], [])
append([item(20, "t4/workflow_root/s:6", kind="step", title="Weighing options fully", tool_name=None, status="completed")])
thought = again(thinking)
check("a finished thought shows once as a reasoning trace", ([f[0] for tg, f in thought if tg == "R"], rows(thought)), (["Weighing options fully"], []))
check("and is not shown again", [f for tg, f in again(thought) if tg == "R"], [])

sid2 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
path2 = os.path.join(tdir, sid2 + ".jsonl")
with open(path2, "w") as f:
    for l in [
        json.dumps({"v": 1, "seq": 0, "ts": "2026-12-30T00:05:00Z", "type": "session", "task": "t", "folder": "/work", "mode": "computer"}),
        item(1, "n1/user", kind="user_message", text="brand new chat prompt here", attachments=[], created_at="2026-12-30T00:05:01Z"),
        item(2, "n1/answer", kind="answer_markdown", markdown="Brand new answer."),
        turn_item(3, "n1", True),
    ]: f.write(l + "\n")
os.utime(path, (now - 5, now - 5)); os.utime(path2, (now, now))
ask = again(compacted)
check("a newer session in the terminal's folder asks for the screen before switching", (tags(ask, "NEED"), field(ask, "PATH")), (["NEED"], path))
switched = again(compacted, screen="brand new chat prompt here")
check("the session the screen shows is taken after /new", (field(switched, "PATH"), tags(switched, "RESET")), (path2, ["RESET"]))
check("the new session's messages show", rows(switched), [("M", ["user", "", "brand new chat prompt here"]), ("M", ["assistant", "final", "Brand new answer."])])

skills_home = tempfile.mkdtemp()
skill_dir = os.path.join(skills_home, ".perplexity", "skills", "user", "lfg-abc")
os.makedirs(skill_dir)
with open(os.path.join(skill_dir, "SKILL.md"), "w") as f:
    f.write("---\nname: lfg\ndescription: End to end\n---\nbody\n")
spec = {"user": ["~/.perplexity/skills/user"], "project": [], "skip": []}
args = [sys.executable, "-I", str(reader), "--app", "perplexity", "--cwd", "/work", "--skills", json.dumps(spec)]
sout = subprocess.run(args, capture_output=True, text=True, env={**os.environ, "HOME": skills_home}).stdout
listed = [tuple(urllib.parse.unquote(x) for x in l.split("|")[1:]) for l in sout.splitlines() if l.startswith("S|")]
check("personal skills under ~/.perplexity/skills/user are listed for /user:<name>", listed, [("lfg", "End to end", "personal")])

if failed:
    print("%d failed" % failed)
    sys.exit(1)
print("all passed")
