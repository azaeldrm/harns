import json, os, sqlite3, subprocess, sys, tempfile, time

LISTER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "layouts", "harns", "mods", "machine-sidebar", "past_sessions.py")
failed = 0


def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r, want %r" % (got, want)))
    if not ok: failed += 1


def log(path, lines, age):
    """A session log of `lines` (objects), last written `age` seconds ago."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(json.dumps(l) for l in lines) + "\n")
    at = time.time() - age
    os.utime(path, (at, at))


def listing(home, limit=60, since=0, raw=False):
    """What past_sessions.py prints with `home` as the home folder, sessions as (harness, id, title, cwd). Nothing on the
    PATH either, docker included: this machine's own Hermes containers aren't the test's."""
    env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "HERMES_HOME", "PPLX_HOME")}
    env.update({"HOME": home, "USERPROFILE": home, "XDG_DATA_HOME": os.path.join(home, "data"), "PATH": os.path.join(home, "no-bin")})
    out = subprocess.run([sys.executable, "-I", LISTER, str(limit), str(since)], capture_output=True, text=True, env=env).stdout
    return json.loads(out) if raw else [(s["a"], s["id"], s["title"], s["cwd"]) for s in json.loads(out)]


with tempfile.TemporaryDirectory() as home:
    projects = os.path.join(home, ".claude", "projects", "-srv-trailhead")
    log(os.path.join(projects, "c1.jsonl"), [
        {"type": "user", "cwd": "/srv/trailhead", "isMeta": True, "message": {"content": "<command-name>/clear</command-name>"}},
        {"type": "user", "cwd": "/srv/trailhead", "timestamp": "2026-11-23T10:00:00.250Z", "message": {"content": [{"type": "text", "text": "Fix the  tile\ncache"}]}},
        {"type": "ai-title", "aiTitle": "Tile cache fix"},
    ], 60)
    log(os.path.join(projects, "c2.jsonl"), [
        {"type": "user", "cwd": "/srv/trailhead", "message": {"content": "Plan the release"}},
        {"type": "ai-title", "aiTitle": "Release plan"}, {"type": "custom-title", "customTitle": "2.0 release"},
    ], 120)
    log(os.path.join(projects, "empty.jsonl"), [{"type": "mode", "mode": "normal"}], 30)
    log(os.path.join(projects, "c2", "subagents", "agent-1.jsonl"), [
        {"type": "user", "cwd": "/srv/trailhead", "message": {"content": "A sub-agent's task"}}], 10)
    codex = os.path.join(home, ".codex")
    log(os.path.join(codex, "sessions", "2026", "11", "23", "rollout-2026-11-23T10-00-00-x1.jsonl"), [
        {"type": "session_meta", "payload": {"id": "x1", "cwd": "/srv/trailhead", "thread_source": "user", "timestamp": "2026-11-23T10:00:00.8115446Z"}},
        {"type": "response_item", "payload": {"role": "user", "content": [{"type": "input_text", "text": "<environment_context>"}]}},
        {"type": "event_msg", "payload": {"type": "user_message", "message": "Add an elevation profile"}},
    ], 180)
    log(os.path.join(codex, "sessions", "2026", "11", "23", "rollout-2026-11-23T11-00-00-x2.jsonl"), [
        {"type": "session_meta", "payload": {"id": "x2", "cwd": "/srv/trailhead", "thread_source": "subagent"}},
        {"type": "event_msg", "payload": {"type": "user_message", "message": "A sub-agent's task"}},
    ], 20)
    log(os.path.join(codex, "session_index.jsonl"), [{"id": "x1", "thread_name": "Elevation profile"}], 0)
    log(os.path.join(home, ".pi", "agent", "sessions", "--srv-trailhead--", "t_p1.jsonl"), [
        {"type": "session", "id": "p1", "cwd": "/srv/trailhead", "timestamp": "2026-11-23T12:00:00+02:00"},
        {"type": "message", "message": {"role": "user", "content": [{"type": "text", "text": "Write the GPX importer's tests"}]}},
    ], 240)
    os.makedirs(os.path.join(home, "data", "opencode"))
    con = sqlite3.connect(os.path.join(home, "data", "opencode", "opencode.db"))
    con.execute("create table session_v2 (id text, directory text, parent_id text, time_created integer, time_updated integer)")
    con.execute("create table session_message (id text, session_id text, type text, seq integer, data text)")
    old = int((time.time() - 300) * 1000)
    con.execute("insert into session_v2 values ('o1', '/srv/trailhead', null, ?, ?)", (old, old))
    con.execute("insert into session_v2 values ('o2', '/srv/trailhead', 'o1', ?, ?)", (old, old + 1000))
    con.execute("insert into session_message values ('m1', 'o1', 'user', 0, ?)", (json.dumps({"text": "Refactor the sync queue"}),))
    con.commit(); con.close()

    got = listing(home)
    check("every harness's sessions, the last written first", [(a, i) for a, i, _, _ in got],
          [("claude", "c1"), ("claude", "c2"), ("codex", "x1"), ("pi", "p1"), ("opencode", "o1")])
    check("titles: set by hand, else the harness's own; none when it gave none", [t for _, _, t, _ in got],
          ["Tile cache fix", "2.0 release", "Elevation profile", "", ""])
    check("each with its first typed message, on one line", [s["prompt"] for s in listing(home, raw=True)],
          ["Fix the tile cache", "Plan the release", "Add an elevation profile", "Write the GPX importer's tests", "Refactor the sync queue"])
    check("each in its folder", {c for _, _, _, c in got}, {"/srv/trailhead"})
    whole = listing(home, raw=True)
    base = 1795428000000
    check("each says when it started, in ms", [s.get("start") for s in whole], [base + 250, None, base + 811, base, old])
    since = whole[2]["at"]
    again = listing(home, since=since, raw=True)
    check("since a time, only sessions written at or after it are returned",
          [s["id"] for s in again], ["c1", "c2", "x1"])
    check("since after every session returns an empty delta",
          listing(home, since=whole[0]["at"] + 1, raw=True), [])
    check("at most as many as asked", [(a, i) for a, i, _, _ in listing(home, 2)], [("claude", "c1"), ("claude", "c2")])

with tempfile.TemporaryDirectory() as home:
    os.makedirs(os.path.join(home, ".hermes"))
    con = sqlite3.connect(os.path.join(home, ".hermes", "state.db"))
    con.execute("create table sessions (id text, source text, parent_session_id text, started_at real, ended_at real, last_activity_at real, title text, message_count integer)")
    con.execute("create table messages (id integer primary key, session_id text, role text, content text)")
    now = time.time()
    for row in [("h1", "local", None, now - 900, None, now - 60, "Rotate the backups", 4),
                ("h2", "tui", None, now - 800, now - 100, None, None, 2),
                ("h3", "telegram", None, now - 700, None, now - 30, "A Telegram chat", 9),
                ("h4", "local", "h1", now - 600, None, now - 20, "A sub-session", 3),
                ("h5", "local", None, now - 500, None, now - 10, None, 0)]:
        con.execute("insert into sessions values (?, ?, ?, ?, ?, ?, ?, ?)", row)
    con.execute("insert into messages (session_id, role, content) values ('h2', 'user', ?)", ('<hc from="hilltop/t9">Check the  disk</hc>',))
    con.commit(); con.close()
    got = listing(home)
    check("Hermes: the first message as written, for the sidebar to name from",
          [s["prompt"] for s in listing(home, raw=True)], ["", '<hc from="hilltop/t9">Check the disk</hc>'])
    check("Hermes: its terminal sessions, not its gateway's, sub-sessions' or empty ones, the last active first",
          [(a, i) for a, i, _, _ in got], [("hermes", "h1"), ("hermes", "h2")])
    check("Hermes: its title; reopened from the home folder",
          [(t, c) for _, _, t, c in got], [("Rotate the backups", "~"), ("", "~")])
    h_raw = listing(home, raw=True)
    check("Hermes: since filters out older sessions",
          [s["id"] for s in listing(home, since=h_raw[0]["at"], raw=True)], ["h1"])

with tempfile.TemporaryDirectory() as home:
    root = os.path.join(home, ".gemini", "antigravity-cli")
    os.makedirs(root)
    con = sqlite3.connect(os.path.join(root, "conversation_summaries.db"))
    con.execute("create table conversation_summaries (conversation_id text, title text, step_count integer, last_modified_time datetime, workspace_uris text)")
    con.execute("create table conversation_parents (conversation_id text primary key, parent_id text)")
    for row in [("a1", "Hilltop Definition", 6, "2026-12-04 19:16:02.38764124+00:00", "[]"),
                ("a2", "", 2, "2026-12-04 19:11:06.741251095+00:00", '["file:///srv/work/my%20app"]'),
                ("a3", "A helper", 3, "2026-12-04 19:12:00.0+00:00", "[]"),
                ("a4", "Empty", 0, "2026-12-04 19:13:00.0+00:00", "[]"),
                ("a5", "On Windows", 1, "2026-12-04 19:05:00.0+00:00", '[null, "file:///C:/work/project"]')]:
        con.execute("insert into conversation_summaries values (?, ?, ?, ?, ?)", row)
    con.execute("insert into conversation_parents values ('a3', 'a1')")
    con.commit(); con.close()
    for cid, said in [("a1", "Define a hilltop"), ("a2", '<hc from="hilltop/t9">Name the  capital</hc>'), ("a3", "help"), ("a4", "x"), ("a5", "y")]:
        logs = os.path.join(root, "brain", cid, ".system_generated", "logs")
        os.makedirs(logs)
        with open(os.path.join(logs, "transcript_full.jsonl"), "w") as f:
            f.write(json.dumps({"step_index": 0, "type": "USER_INPUT", "created_at": "2026-12-04T19:10:00Z",
                                "content": "<USER_REQUEST>\n%s\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>" % said}) + "\n")
    with open(os.path.join(root, "history.jsonl"), "w") as f:
        f.write(json.dumps({"display": "x", "workspace": "/srv/work", "conversationId": "a1"}) + "\n")
    got = listing(home)
    check("Antigravity: its conversations, not sub-conversations or empty ones, the last changed first",
          [(a, i) for a, i, _, _ in got], [("agy", "a1"), ("agy", "a2"), ("agy", "a5")])
    check("Antigravity: its title; its folder from the summary, else its prompt history",
          [(t, c) for _, _, t, c in got][:2], [("Hilltop Definition", "/srv/work"), ("", "/srv/work/my app")])
    check("Antigravity: its first prompt without agy's metadata",
          [s["prompt"] for s in listing(home, raw=True)][:2], ["Define a hilltop", '<hc from="hilltop/t9">Name the capital</hc>'])
    check("Antigravity: a Windows workspace URI reopens in its drive's folder", got[2][3], "C:/work/project")
    a_raw = listing(home, raw=True)
    check("Antigravity: since filters out older conversations",
          [s["id"] for s in listing(home, since=a_raw[0]["at"], raw=True)], ["a1"])

with tempfile.TemporaryDirectory() as home:
    log(os.path.join(home, ".claude", "projects", "-srv", "c1.jsonl"), [
        {"type": "user", "cwd": "/srv", "message": {"content": '<hc from="t32 r-research">Done: the report</hc>'}}], 60)
    log(os.path.join(home, ".claude", "projects", "-srv", "c2.jsonl"), [
        {"type": "user", "cwd": "/srv", "message": {"content": "Plan it"}}, {"type": "summary", "summary": "Planning"}], 90)
    os.makedirs(os.path.join(home, "data", "opencode"))
    con = sqlite3.connect(os.path.join(home, "data", "opencode", "opencode.db"))
    con.execute("create table session_v2 (id text, directory text, parent_id text, time_created integer, time_updated integer, title text)")
    con.execute("create table session_message (id text, session_id text, type text, seq integer, data text)")
    old = int((time.time() - 300) * 1000)
    for n, title in enumerate(["New session - 2026-12-01T10:00:00.000Z", "<think> Okay, the user wants", "Sync queue"]):
        con.execute("insert into session_v2 values (?, '/srv', null, ?, ?, ?)", ("o%d" % n, old, old - n, title))
        con.execute("insert into session_message values (?, ?, 'user', 0, ?)", ("m%d" % n, "o%d" % n, json.dumps({"text": "Refactor"})))
    con.commit(); con.close()
    got = listing(home, raw=True)
    check("an agent's message counts as a first message; Claude's summary is its title when it has no other",
          [(s["title"], s["prompt"]) for s in got[:2]], [("", '<hc from="t32 r-research">Done: the report</hc>'), ("Planning", "Plan it")])
    check("OpenCode: its placeholder and a title model's reasoning aren't titles", [s["title"] for s in got[2:]], ["", "", "Sync queue"])

with tempfile.TemporaryDirectory() as home:
    root = os.path.join(home, ".perplexity", "computer", "runtime", "prod")
    log(os.path.join(root, "transcripts", "u1.jsonl"), [
        {"v": 1, "type": "session", "task": "u1", "folder": "~/trailhead", "ts": "2026-12-04T19:10:00Z"},
        {"v": 1, "type": "item", "item": {"id": "t1/user", "kind": "user_message", "text": "Fix the  tile"}},
        {"v": 1, "type": "item", "item": {"id": "t1/answer", "kind": "answer_markdown", "markdown": "Done"}},
    ], 80)
    log(os.path.join(root, "transcripts", "u2.jsonl"), [
        {"v": 1, "type": "session", "task": "u2", "folder": "/srv/trailhead", "ts": "2026-12-04T19:00:00Z"},
        {"v": 1, "type": "item", "item": {"id": "t2/user", "kind": "user_message", "text": "Plan the migration"}},
    ], 40)
    os.makedirs(os.path.join(root, "sessions"), exist_ok=True)
    with open(os.path.join(root, "sessions", "123.json"), "w") as f:
        json.dump({"sessionId": "u1", "folder": "~/trailhead", "title": "Tile fix"}, f)
    got = listing(home, raw=True)
    check("Perplexity: its transcripts, newest first, the running CLI's title beside the first message",
          [(s["a"], s["id"], s["title"], s["prompt"], s["cwd"]) for s in got],
          [("perplexity", "u2", "", "Plan the migration", "/srv/trailhead"), ("perplexity", "u1", "Tile fix", "Fix the tile", "~/trailhead")])
    check("Perplexity: its start and last-written times in ms",
          [s["id"] for s in listing(home, since=got[0]["at"], raw=True)], ["u2"])
    check("Perplexity: each transcript's started time", [s["start"] is not None for s in got], [True, True])

with tempfile.TemporaryDirectory() as home:
    check("a machine without any harness lists nothing", listing(home), [])

if failed:
    print("%d failed" % failed)
    sys.exit(1)
