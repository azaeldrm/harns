import json, os, subprocess, sys, tempfile, time, urllib.parse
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
    user('<hc from="homelab/t9">check the disk</hc>'),
    reply(calls=[{"name": "run_command", "args": {"CommandLine": "df -h /", "WaitMsBeforeAsync": 5000}}, {"name": "read_file", "args": {"Path": work + "/notes.md"}}]),
    result("Command exited with code 0.\n\nCommand output:\n/dev/sda1 40% /"),
    result("Showing lines 1-1 of 1\n1: fine"),
    reply("The disk is 40% full."),
], workspace=work)
started = int((time.time() - 60) * 1000)
out = run(home, "--created", str(started), "--cwd", work)
check("its folder's conversation is read", [f for t, f in out if t == "PATH"], [[path]])
check("the person's words without agy's metadata, its calls with their results, and its reply, in order", said(out), [
    ("M", '<hc from="homelab/t9">check the disk</hc>'), ("C", json.dumps({"k": "shell", "d": "df -h /"}, separators=(",", ":"))),
    ("C", json.dumps({"k": "read", "d": "notes.md"}, separators=(",", ":"))),
    ("O", "Command exited with code 0.\n\nCommand output:\n/dev/sda1 40% /"), ("O", "Showing lines 1-1 of 1\n1: fine"), ("M", "The disk is 40% full.")])
check("each result goes to its own call", [f[0] for t, f in out if t in ("C", "O")], ["s2", "s3", "s2", "s3"])
check("the model, the effort its id carries, the context, and agy's default mode (no --mode)", json.loads(field(out, "META")),
      {"mode": "auto", "model": "gemini-4-hydrogen-high", "effort": "high", "context": 1500})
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
check("none written since the terminal started: waiting", [f for t, f in run(home, "--created", str(int((time.time() + 3600) * 1000)), "--cwd", work) if t == "NOTE"],
      [["Waiting for this Antigravity conversation to start."]])
sys.exit(1 if failed else 0)
