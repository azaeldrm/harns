import json, os, sqlite3, subprocess, sys, tempfile, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

def make_home(home, sessions):
    """A Hermes home (~/.hermes) whose state.db has the tables the reader uses, holding `sessions` and their messages."""
    os.makedirs(os.path.join(home, ".hermes"), exist_ok=True)
    con = sqlite3.connect(os.path.join(home, ".hermes", "state.db"))
    con.execute("create table sessions (id text primary key, source text, parent_session_id text, started_at real, last_activity_at real, model text)")
    con.execute("create table messages (id integer primary key, session_id text, role text, content text, tool_call_id text, tool_calls text,"
                " timestamp real, token_count integer, reasoning text, reasoning_content text)")
    for sid, source, parent, started, active, messages in sessions:
        con.execute("insert into sessions values (?, ?, ?, ?, ?, 'Maya-XS')", (sid, source, parent, started, active))
        for role, content, extra in messages:
            con.execute("insert into messages (session_id, role, content, tool_call_id, tool_calls, timestamp, reasoning) values (?, ?, ?, ?, ?, ?, ?)",
                        (sid, role, content, extra.get("call_id"), json.dumps(extra["calls"]) if "calls" in extra else None, started + 1, extra.get("reasoning")))
    con.commit(); con.close()

def run(home, *extra):
    """The reader's tagged output for a Hermes terminal, with `home` as the home folder and no docker to ask."""
    env = {k: v for k, v in os.environ.items() if k != "HERMES_HOME"}
    env.update({"HOME": home, "PATH": os.path.join(home, "no-bin")})
    out = subprocess.run([sys.executable, "-I", str(reader), "--app", "hermes", "--label", "Hermes", *extra], capture_output=True, text=True, env=env).stdout
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]

def read(home, created, known="", screen=""):
    return run(home, "--created", str(created), *(["--known", known] if known else []), *(["--screen", screen] if screen else []))

call = {"id": "call_1", "type": "function", "function": {"name": "terminal", "arguments": json.dumps({"command": "df -h /"})}}
home = tempfile.mkdtemp()
make_home(home, [
    ("old", "local", None, 100, 200, [("user", "from before the terminal", {})]),
    ("new", "local", None, 1000, 1100, [
        ("user", '<hc from="homelab/t9">check the disk</hc>', {}),
        ("assistant", "", {"calls": [call], "reasoning": "run df"}),
        ("tool", json.dumps({"output": "/dev/sda1 40% /", "exit_code": 0, "error": None}), {"call_id": "call_1"}),
        ("assistant", "The disk is 40% full.", {}),
    ]),
    ("chat", "telegram", None, 1000, 1200, [("user", "a Telegram chat", {})]),
    ("helper", "local", "new", 1000, 1300, [("user", "a sub-session", {})]),
])
db = os.path.join(home, ".hermes", "state.db")
out = read(home, 990 * 1000)
check("the terminal session Hermes wrote to since the terminal started is read, not its gateway's or a sub-session",
      [f for t, f in out if t == "PATH"], [[db + "#new"]])
check("messages, a tool call with its output, and reasoning come through in order",
      [(t, f[-1]) for t, f in out if t in ("M", "C", "O", "R")],
      [("M", '<hc from="homelab/t9">check the disk</hc>'), ("R", "run df"), ("C", json.dumps({"k": "shell", "d": "df -h /"}, separators=(",", ":"))),
       ("O", "/dev/sda1 40% /"), ("M", "The disk is 40% full.")])
check("its model comes with it", [json.loads(f[0]).get("model") for t, f in out if t == "META"], ["Maya-XS"])
check("every read is whole", [t for t, f in out if t == "RESET"], ["RESET"])
check("a known session is kept while it's the newest written", [f for t, f in read(home, 990 * 1000, known=db + "#new") if t == "PATH"], [[db + "#new"]])
check("another Hermes terminal writing its own session doesn't take this one's away",
      [f for t, f in run(home, "--created", str(50 * 1000), "--known", db + "#old", "--peers", "1") if t == "PATH"], [[db + "#old"]])
check("started before both: two candidates, so the screen decides", [t for t, f in read(home, 50 * 1000) if t == "NEED"], ["NEED"])
check("the one the screen shows", [f for t, f in read(home, 50 * 1000, screen="The disk is 40% full.") if t == "PATH"], [[db + "#new"]])
check("none since the terminal started: waiting", [f for t, f in read(home, 5000 * 1000) if t == "NOTE"], [["Waiting for this Hermes conversation to start."]])
check("no Hermes home here: says so", [f for t, f in read(tempfile.mkdtemp(), 990 * 1000) if t == "NOTE"], [["Couldn't find where this Hermes keeps its sessions."]])

skill = os.path.join(home, ".hermes", "skills", "devops", "rotate-backups")
os.makedirs(skill)
with open(os.path.join(skill, "SKILL.md"), "w") as f: f.write("---\nname: rotate-backups\ndescription: Rotate old backups\n---\n")
spec = json.dumps({"user": ["{hermes}/skills"], "project": [], "skip": []})
check("its skills come from its home's skills folder, wherever that home is",
      [f for t, f in run(home, "--skills", spec) if t == "S"], [["rotate-backups", "Rotate old backups", "personal"]])
check("a Hermes home of this machine's own: it doesn't run in a container", [t for t, f in run(home, "--commands", "{}") if t == "W"], [])
sys.exit(1 if failed else 0)
