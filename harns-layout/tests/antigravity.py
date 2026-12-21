import json, os, sqlite3, subprocess, sys, tempfile, time, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

def conversation(home, cid, steps, workspace=None, history=None):
    """An agy conversation log (brain/<cid>/.system_generated/logs/transcript_full.jsonl) and where it ran."""
    logs = os.path.join(home, ".gemini", "antigravity-cli", "brain", cid, ".system_generated", "logs")
    os.makedirs(logs, exist_ok=True)
    path = os.path.join(logs, "transcript_full.jsonl")
    with open(path, "w") as f:
        for i, s in enumerate(steps): f.write(json.dumps(dict(step_index=i, status="DONE", created_at="2026-12-04T19:%02d:00Z" % i, **s)) + "\n")
    if workspace:
        with open(os.path.join(home, ".gemini", "antigravity-cli", "history.jsonl"), "a") as f:
            f.write(json.dumps({"display": "x", "timestamp": 1, "workspace": workspace, "conversationId": cid}) + "\n")
    return path

def run(home, *extra):
    """The reader's tagged output for an agy terminal, with `home` as the home folder."""
    env = {k: v for k, v in os.environ.items()}
    env["HOME"] = home
    out = subprocess.run([sys.executable, "-I", str(reader), "--app", "antigravity", "--label", "Antigravity", *extra], capture_output=True, text=True, env=env).stdout
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]

def said(o): return [(t, f[-1]) for t, f in o if t in ("M", "C", "O")]
def field(o, tag): return next((f[0] for t, f in o if t == tag), None)

home = tempfile.mkdtemp()
work = os.path.join(home, "work")
os.makedirs(work)
user = lambda text: {"source": "USER_EXPLICIT", "type": "USER_INPUT", "content": "<USER_REQUEST>\n%s\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: now.\n</ADDITIONAL_METADATA>" % text}
reply = lambda text=None, calls=None, model="gemini-4-hydrogen-high": dict({"source": "MODEL", "type": "PLANNER_RESPONSE", "model": model, "input_tokens": 1200, "cache_read_tokens": 300, "output_tokens": 40},
                                                                           **({"content": text} if text else {}), **({"tool_calls": calls} if calls else {}))
result = lambda text: {"source": "MODEL", "type": "GENERIC", "content": "Created At: 2026-12-04T14:00:00-05:00\nCompleted At: 2026-12-04T14:00:01-05:00\n" + text}
path = conversation(home, "c-mine", [
    user('<hc from="hilltop/t9">check the disk</hc>'),
    reply(calls=[{"name": "run_command", "args": {"CommandLine": "df -h /", "WaitMsBeforeAsync": 5000}}, {"name": "read_file", "args": {"Path": work + "/notes.md"}}]),
    result("Command exited with code 0.\n\nCommand output:\n/dev/sda1 40% /"),
    result("Showing lines 1-1 of 1\n1: fine"),
    reply("The disk is 40% full."),
], workspace=work)
started = int((time.time() - 60) * 1000)
out = run(home, "--created", str(started), "--cwd", work)
check("its folder's conversation is read", [f for t, f in out if t == "PATH"], [[path]])
check("the person's words without agy's metadata, its calls with their results, and its reply, in order", said(out), [
    ("M", '<hc from="hilltop/t9">check the disk</hc>'), ("C", json.dumps({"k": "shell", "d": "df -h /"}, separators=(",", ":"))),
    ("C", json.dumps({"k": "read", "d": "notes.md"}, separators=(",", ":"))),
    ("O", "Command exited with code 0.\n\nCommand output:\n/dev/sda1 40% /"), ("O", "Showing lines 1-1 of 1\n1: fine"), ("M", "The disk is 40% full.")])
check("each result goes to its own call", [f[0] for t, f in out if t in ("C", "O")], ["s2", "s3", "s2", "s3"])
check("the model, the effort its id carries, the context, and agy's default mode (no --mode)", json.loads(field(out, "META")),
      {"mode": "auto", "model": "gemini-4-hydrogen-high", "effort": "high", "context": 1500})
def varint(n):
    """A number as protobuf writes it."""
    out = b""
    while True:
        n, low = n >> 7, n & 127
        out += bytes([low | (128 if n else 0)])
        if not n: return out

def number(field, n): return varint(field << 3) + varint(n)
def nested(field, data): return varint(field << 3 | 2) + varint(len(data)) + data

root = os.path.join(home, ".gemini", "antigravity-cli")
os.makedirs(os.path.join(root, "conversations"))
con = sqlite3.connect(os.path.join(root, "conversations", "c-mine.db"))
con.execute("create table gen_metadata (idx integer, data blob, size integer)")
request = lambda window: nested(1, number(2, 9) + nested(9, nested(10, number(1, 1400) + number(4, window)))) + nested(3, b"x" * 300)
con.executemany("insert into gen_metadata values (?, ?, 0)", [(0, request(840000)), (1, request(512000))])
con.commit()
names = sqlite3.connect(os.path.join(root, "conversation_summaries.db"))
names.execute("create table conversation_summaries (conversation_id text, title text, workspace_uris text)")
names.executemany("insert into conversation_summaries values (?, ?, ?)", [("c-else", "Another", None), ("c-mine", "Check The Disk", json.dumps(["file://" + work]))])
names.commit()
told = json.loads(field(run(home, "--created", str(started), "--cwd", work), "META"))
check("the window agy noted with its newest request, and the conversation's title", (told.get("window"), told.get("title")), (512000, "Check The Disk"))
con.execute("insert into gen_metadata values (2, ?, 0)", (bytes([10, 255, 255]),)); con.commit()
told = json.loads(field(run(home, "--created", str(started), "--cwd", work), "META"))
check("a record of another shape leaves the window out, not the rest", (told.get("window"), told.get("context")), (None, 1500))
check("a first read is whole", [t for t, f in out if t == "RESET"], ["RESET"])
more = run(home, "--created", str(started), "--cwd", work, "--known", path, "--offset", field(out, "OFFSET"))
check("a read after it gives only what's new (nothing here)", (said(more), [t for t, f in more if t == "RESET"]), ([], []))
with open(path, "a") as f: f.write(json.dumps(dict(step_index=5, status="DONE", created_at="2026-12-04T19:09:00Z", **user("and memory?"))) + "\n")
more = run(home, "--created", str(started), "--cwd", work, "--known", path, "--offset", field(out, "OFFSET"))
check("then the step agy added", said(more), [("M", "and memory?")])

other = os.path.join(home, "other")
os.makedirs(other)
conversation(home, "c-other", [user("from elsewhere"), reply("Hello there from the other folder.")], workspace=other)
check("another folder's conversation isn't this terminal's", [f for t, f in run(home, "--created", str(started), "--cwd", work) if t == "PATH"], [[path]])
lone = tempfile.mkdtemp()
check("in a folder with none, a conversation from elsewhere waits for the screen to confirm it", [t for t, f in run(home, "--created", str(started), "--cwd", lone) if t == "NEED"], ["NEED"])
check("the one the screen shows", [f[0].split(os.sep)[-4] for t, f in run(home, "--created", str(started), "--cwd", lone, "--screen", "> from elsewhere\n  Hello there from the other folder.") if t == "PATH"], ["c-other"])
with open(path, "a") as f:
    f.write(json.dumps(dict(step_index=6, status="DONE", created_at="2026-12-04T19:10:00Z", **user("Explain <USER_REQUEST>x</USER_REQUEST> tags please"))) + "\n")
more = run(home, "--created", str(started), "--cwd", work, "--known", path, "--offset", field(more, "OFFSET"))
check("a request that itself mentions agy's tags comes through whole", said(more), [("M", "Explain <USER_REQUEST>x</USER_REQUEST> tags please")])
with open(os.path.join(home, ".gemini", "antigravity-cli", "history.jsonl"), "a") as f: f.write('["not", "a record"]\n{"conversationId": 3, "workspace": null}\n')
check("a history line of another shape doesn't stop the search", [f for t, f in run(home, "--created", str(started), "--cwd", work) if t == "PATH"], [[path]])
conversation(home, "c-newer", [user("another agy here"), reply("Something newer in the same folder.")], workspace=work)
os.utime(path, (time.time() - 5, time.time() - 5))
check("another agy in the folder: the known one stays, read while the screen is asked for",
      [(t, f) for t, f in run(home, "--created", str(started), "--cwd", work, "--peers", "1", "--known", path) if t in ("PATH", "NEED")], [("NEED", ["screen"]), ("PATH", [path])])
check("the newer one on this screen (a /new here) is followed",
      [f[0].split(os.sep)[-4] for t, f in run(home, "--created", str(started), "--cwd", work, "--peers", "1", "--known", path, "--screen", "> Something newer in the same folder.") if t == "PATH"], ["c-newer"])
if os.path.isdir("/proc"):
    open(os.path.join(root, "conversations", "c-unwritten.db"), "w").close()
    for cid, want in (("c-mine", [path]), ("c-unwritten", [""])):
        agy = subprocess.Popen([sys.executable, "-c", "import sys, time; f = open(sys.argv[1]); print(1, flush=True); time.sleep(30)", os.path.join(root, "conversations", cid + ".db")], stdout=subprocess.PIPE)
        agy.stdout.readline()
        out = run(home, "--created", str(started), "--cwd", work, "--peers", "3", "--pid", str(agy.pid))
        check("with several in the folder, the one its process has open, no screen needed: " + cid, ([f for t, f in out if t == "PATH"], [t for t, f in out if t == "NEED"]), ([want], []))
        agy.kill()
    os.makedirs(os.path.join(root, "presence"), exist_ok=True)
    open(os.path.join(root, "presence", "c-mine.lock"), "w").close()
    agy = subprocess.Popen([sys.executable, "-c", "import sys, time; f = open(sys.argv[1]); print(1, flush=True); time.sleep(30)", os.path.join(root, "presence", "c-mine.lock")], stdout=subprocess.PIPE)
    agy.stdout.readline()
    out = run(home, "--created", str(started), "--cwd", work, "--peers", "3", "--pid", str(agy.pid), "--known", field(run(home, "--created", str(started), "--cwd", work, "--peers", "1", "--known", path, "--screen", "> Something newer in the same folder."), "PATH"))
    check("idle, its database closed: the conversation whose presence lock its process holds, even over a newer one its screen repeats",
          ([f for t, f in out if t == "PATH"], [t for t, f in out if t == "NEED"]), ([[path]], []))
    agy.kill()
check("none written since the terminal started: waiting", [f for t, f in run(home, "--created", str(int((time.time() + 3600) * 1000)), "--cwd", work) if t == "NOTE"],
      [["Waiting for this Antigravity conversation to start."]])

live_work = tempfile.mkdtemp()
live_path = conversation(home, "c-live", [
    user("run the checks"),
    reply(calls=[
        {"name": "update_steps", "args": {"steps": [{"title": "Run checks", "status": "in_progress"}]}},
        {"name": "run_command", "args": {"CommandLine": "npm test", "toolSummary": "Run layout test suite"}},
        {"name": "read_file", "args": {"Path": "/repo/main.js"}},
    ]),
], workspace=live_work)
live_calls = [json.loads(f[-1]) for t, f in run(home, "--created", str(started), "--cwd", live_work, "--known", live_path) if t == "C"]
check("run_command carries toolSummary and update_steps carries the active step label",
      [(c.get("k"), c.get("d"), c.get("l")) for c in live_calls],
      [("other", "update_steps", "Run checks"), ("shell", "npm test", "Run layout test suite"), ("read", "main.js", None)])

sys.exit(1 if failed else 0)
