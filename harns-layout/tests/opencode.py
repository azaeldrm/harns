import json, os, sqlite3, subprocess, sys, tempfile, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

def make_db(data_home, rows, timed=True):
    """An OpenCode database with the tables the reader uses, holding `rows` (sessions and their messages); `timed`: the
    v2 session_message with time_created and time_updated (OpenCode 2.2), else the earlier one without."""
    os.makedirs(os.path.join(data_home, "opencode"), exist_ok=True)
    con = sqlite3.connect(os.path.join(data_home, "opencode", "opencode.db"))
    con.execute("create table session_v2 (id text primary key, directory text, parent_id text, time_created integer, time_updated integer)")
    con.execute("create table session_message (id text primary key, session_id text, type text, seq integer, data text"
                + (", time_created integer, time_updated integer)" if timed else ")"))
    for sid, directory, created, updated, messages in rows:
        con.execute("insert into session_v2 values (?, ?, null, ?, ?)", (sid, directory, created, updated))
        for seq, (kind, data) in enumerate(messages, 1):
            add_row(con, sid, seq, kind, data, created + seq, timed)
    con.commit(); con.close()

def add_row(con, sid, seq, kind, data, at, timed=True):
    con.execute("insert into session_message (id, session_id, type, seq, data" + (", time_created, time_updated) values (?, ?, ?, ?, ?, ?, ?)" if timed else ") values (?, ?, ?, ?, ?)"),
                ("%s-%d" % (sid, seq), sid, kind, seq, json.dumps(data), *((at, at) if timed else ())))

def read(data_home, cwd, created, known="", offset="", hint="", screen=""):
    """The reader's tagged output for an OpenCode terminal in `cwd`, as (tag, fields) pairs."""
    args = [sys.executable, "-I", str(reader), "--app", "opencode", "--label", "OpenCode", "--created", str(created), "--cwd", cwd]
    if known: args += ["--known", known]
    if offset: args += ["--offset", offset, "--hint", hint]
    if screen: args += ["--screen", screen]
    out = subprocess.run(args, capture_output=True, text=True, check=True, env={**os.environ, "XDG_DATA_HOME": data_home}).stdout
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]

home = tempfile.mkdtemp()
tool = {"type": "tool", "id": "c1", "name": "shell", "state": {"input": {"command": "ls"}, "content": [{"type": "text", "text": "a.txt\n"}]}}
make_db(home, [
    ("old", "/work", 1000, 2000, [("user", {"text": "from before the terminal"})]),
    ("new", "/work", 50000, 60000, [
        ("user", {"text": "list the files", "files": []}),
        ("assistant", {"content": [{"type": "reasoning", "text": ""}, tool, {"type": "reasoning", "text": "one file"}]}),
        ("assistant", {"content": [{"type": "text", "text": "There's a.txt."}]}),
        ("idle", {"outcome": "succeeded"}),
    ]),
    ("elsewhere", "/other", 50000, 70000, [("user", {"text": "not this folder"})]),
])
db = os.path.join(home, "opencode", "opencode.db")
out = read(home, "/work", 55000)
check("the session started in the terminal's folder after it opened is read", [f for t, f in out if t == "PATH"], [[db + "#new"]])
check("messages, a tool call with its output, and reasoning come through in order",
      [(t, f[-1]) for t, f in out if t in ("M", "C", "O", "R")],
      [("M", "list the files"), ("C", json.dumps({"k": "shell", "d": "ls"}, separators=(",", ":"))), ("O", "a.txt"), ("R", "one file"), ("M", "There's a.txt.")])
check("a first read starts over (the whole session)", [t for t, f in out if t == "RESET"], ["RESET"])

def field(o, tag): return next((f[0] for t, f in o if t == tag), None)
def said(o): return [(t, f[-1]) for t, f in o if t in ("M", "C", "O", "R")]
def again(o): return read(home, "/work", 55000, known=db + "#new", offset=field(o, "OFFSET"), hint=field(o, "HINT"))
quiet = again(out)
check("an idle session's next read gives nothing again and doesn't start over", (said(quiet), [t for t, f in quiet if t == "RESET"]), ([], []))
con = sqlite3.connect(db)
add_row(con, "new", 5, "user", {"text": "and the size?"}, 50005)
add_row(con, "new", 6, "assistant", {"content": [{"type": "text", "text": "It's"}], "time": {"created": 50006}}, 50006)
con.commit()
more = again(quiet)
check("only the rows added since come through", (said(more), [t for t, f in more if t == "RESET"]), ([("M", "and the size?"), ("M", "It's")], []))
con.execute("update session_message set data = ?, time_updated = 50007 where id = 'new-6'", (json.dumps({"content": [{"type": "text", "text": "It's 2 KB."}]}),))
con.commit()
streamed = again(more)
check("a reply OpenCode rewrites as it streams starts over, so it shows whole", ([t for t, f in streamed if t == "RESET"], said(streamed)[-1]), (["RESET"], ("M", "It's 2 KB.")))
check("once it stops changing, reads go on from it", said(again(streamed)), [])
con.close()

old_home = tempfile.mkdtemp()
make_db(old_home, [("s", "/work", 50000, 60000, [("user", {"text": "hello"})])], timed=False)
old_db = os.path.join(old_home, "opencode", "opencode.db")
first = read(old_home, "/work", 55000)
oc = sqlite3.connect(old_db); oc.execute("update session_message set data = ? where id = 's-1'", (json.dumps({"text": "hello again"}),)); oc.commit(); oc.close()
check("without time columns (earlier v2), a row changed in place still starts over",
      [t for t, f in read(old_home, "/work", 55000, known=old_db + "#s", offset=field(first, "OFFSET"), hint=field(first, "HINT")) if t == "RESET"], ["RESET"])
check("a session the chat already knows is kept", [f for t, f in read(home, "/work", 1, known=db + "#old") if t == "PATH"], [[db + "#old"]])
check("no session yet: waiting", [f for t, f in read(home, "/nowhere", 90000) if t == "NOTE"], [["Waiting for this OpenCode conversation to start."]])
check("none in its folder, others updated since: asks for the screen first", [t for t, f in read(home, "/nowhere", 55000) if t == "NEED"], ["NEED"])
check("no OpenCode database: waiting too", [f for t, f in read(tempfile.mkdtemp(), "/work", 55000) if t == "NOTE"], [["Waiting for this OpenCode conversation to start."]])

parts_home = tempfile.mkdtemp()
make_db(parts_home, [("s", "/work", 50000, 60000, [
    ("user", {"text": "check the file"}),
    ("assistant", {"content": [], "agent": "build", "model": {"id": "test-model"},
                   "tokens": {"input": 12, "cache": {"read": 30}, "output": 8}}),
    ("assistant", {"content": [{"type": "text", "text": "A message from before the upgrade."}]}),
])])
parts_db = os.path.join(parts_home, "opencode", "opencode.db")
pc = sqlite3.connect(parts_db)
pc.execute("create table session_part (message_id text, session_id text, ordinal integer, type text, call_id text, "
           "time_created integer, time_updated integer, data text, primary key (message_id, ordinal))")

def add_part(ordinal, data):
    pc.execute("insert into session_part values ('s-2', 's', ?, ?, ?, 50002, 50002, ?)",
               (ordinal, data['type'], data.get('id'), json.dumps(data)))

reply = "The file is ready to read."
add_part(2, {"type": "text", "text": reply})
add_part(0, {"type": "reasoning", "text": "look for the file"})
add_part(1, tool)
pc.commit()
parts = read(parts_home, "/other", 55000, screen=reply)
check("separate reply text confirms a session even when it was opened from another directory", field(parts, "PATH"), parts_db + "#s")
check("separate OpenCode parts retain their order and old inline parts still render",
      said(parts), [("M", "check the file"), ("R", "look for the file"),
                    ("C", '{"k":"shell","d":"ls"}'), ("O", "a.txt"), ("M", reply),
                    ("M", "A message from before the upgrade.")])
check("v2 replies carry model, mode and context without the legacy message table", json.loads(field(parts, "META") or "{}"),
      {"model": "test-model", "mode": "build", "context": 42})

def read_parts_after(previous):
    return read(parts_home, "/work", 55000, known=parts_db + "#s", offset=field(previous, "OFFSET"), hint=field(previous, "HINT"))

check("separate parts aren't repeated on an idle read", said(read_parts_after(parts)), [])
pc.execute("update session_part set data = ? where message_id = 's-2' and ordinal = 2",
           (json.dumps({"type": "text", "text": "The file has finished loading."}),))
pc.commit()
changed = read_parts_after(parts)
check("streaming changes to a part reset the transcript even while the message row stays the same",
      (any(t == "RESET" for t, _ in changed), said(changed)[-2]), (True, ("M", "The file has finished loading.")))
add_part(3, {"type": "text", "text": "One more stream segment."})
pc.commit(); pc.close()
added = read_parts_after(changed)
check("a new part of an existing message is picked up", (any(t == "RESET" for t, _ in added), said(added)[-2]),
      (True, ("M", "One more stream segment.")))
sys.exit(1 if failed else 0)
