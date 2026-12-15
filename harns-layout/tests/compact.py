"""Compaction events across every harness reader: Claude Code, Codex, Pi, OpenCode, Antigravity and Hermes."""
import json, os, re, sqlite3, subprocess, sys, tempfile, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0


def check(name, got, want):
    """Prints PASS or FAIL for one comparison, counting failures."""
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r, want %r" % (got, want)))
    if not ok: failed += 1


def write(home, rel, text):
    """Writes `text` to `rel` under `home`, creating parent folders."""
    path = os.path.join(home, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f: f.write(text)
    return path


def run(home, app, *extra, env=None):
    """Runs the bundled reader for `app` with `home` as HOME, returning (tag, fields) tuples."""
    run_env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "HERMES_HOME", "XDG_DATA_HOME")}
    run_env.update(HOME=home, USERPROFILE=home, XDG_DATA_HOME=os.path.join(home, ".local", "share"), PATH=os.path.join(home, "no-bin"), **(env or {}))
    out = subprocess.run([sys.executable, "-I", str(reader), "--app", app, "--created", "1000", *extra], capture_output=True, text=True, env=run_env).stdout
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]


def events(out):
    """The emitted compact events (decoded dicts) from reader output."""
    return [json.loads(f[1]) for t, f in out if t == "E" and f and f[0] == "compact"]


def messages(out):
    """The emitted (role, text) message pairs from reader output."""
    return [(f[0], f[2]) for t, f in out if t == "M"]


def meta_of(out):
    """The emitted META dict from reader output, or {}."""
    return next((json.loads(f[0]) for t, f in out if t == "META"), {})


with tempfile.TemporaryDirectory() as home:
    project = os.path.join(home, "work")
    logs = os.path.join(home, ".claude", "projects", re.sub(r"[^A-Za-z0-9]", "-", project))
    write(home, ".claude/sessions/4242.json", json.dumps({"pid": 4242, "sessionId": "s1", "cwd": project}))
    u1, a1, cb, sm, cv, cmd, out1 = [f"00000000-0000-4000-8000-{i:012d}" for i in range(1, 8)]
    lines = [
        {"parentUuid": None, "isSidechain": False, "type": "user", "uuid": u1, "message": {"role": "user", "content": "hi"}},
        {"parentUuid": u1, "isSidechain": False, "type": "assistant", "uuid": a1, "message": {"id": "m1", "role": "assistant", "model": "claude-opus-5-5", "content": [{"type": "text", "text": "hello"}], "usage": {"input_tokens": 50000, "cache_read_input_tokens": 80000, "cache_creation_input_tokens": 0}}},
        {"parentUuid": None, "logicalParentUuid": a1, "isSidechain": False, "type": "system", "subtype": "compact_boundary", "content": "Conversation compacted", "compactMetadata": {"trigger": "manual", "preTokens": 131286, "postTokens": 14696}, "uuid": cb},
        {"parentUuid": cb, "isSidechain": False, "type": "user", "isCompactSummary": True, "uuid": sm, "message": {"role": "user", "content": "summary text"}},
        {"parentUuid": sm, "isSidechain": False, "type": "user", "isMeta": True, "uuid": cv, "message": {"role": "user", "content": "<local-command-caveat>x</local-command-caveat>"}},
        {"parentUuid": cv, "isSidechain": False, "type": "user", "uuid": cmd, "message": {"role": "user", "content": "<command-name>/compact</command-name>\n<command-args></command-args>"}},
        {"parentUuid": cmd, "isSidechain": False, "type": "user", "uuid": out1, "message": {"role": "user", "content": "<local-command-stdout>Compacted (ctrl+o to see full summary)</local-command-stdout>"}},
    ]
    log_path = write(home, os.path.relpath(os.path.join(logs, "s1.jsonl"), home).replace(os.sep, "/"), "\n".join(json.dumps(x, separators=(",", ":")) for x in lines) + "\n")
    out = run(home, "claude-code", "--cwd", project, "--hint", "4242")
    check("Claude Code emits compact event with trigger and pre/post tokens", events(out), [{"trigger": "manual", "pre": 131286, "post": 14696}])
    check("Claude Code drops the trailing /compact bubble and summary after compact_boundary", messages(out), [("user", "hi"), ("assistant", "hello")])
    check("Claude Code resets context to 0 after compact_boundary", meta_of(out).get("context"), 0)

with tempfile.TemporaryDirectory() as home:
    lines = [
        {"timestamp": "2026-12-14T00:00:01Z", "type": "session_meta", "payload": {"cwd": home, "timestamp": "2026-12-14T00:00:01Z"}},
        {"timestamp": "2026-12-14T00:00:02Z", "type": "response_item", "payload": {"type": "compaction", "id": "cmp_inherited", "encrypted_content": "abc"}},
        {"timestamp": "2026-12-14T00:00:03Z", "type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "hello"}]}},
        {"timestamp": "2026-12-14T00:00:04Z", "type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 90000}, "model_context_window": 200000}}},
        {"timestamp": "2026-12-14T00:00:05Z", "type": "compacted", "payload": {"message": "", "replacement_history": []}},
        {"timestamp": "2026-12-14T00:00:05Z", "type": "event_msg", "payload": {"type": "context_compacted"}},
    ]
    path = write(home, ".codex/sessions/2026/12/14/rollout-2026-12-14T00-00-01-11111111-1111-1111-1111-111111111111.jsonl", "\n".join(json.dumps(x, separators=(",", ":")) for x in lines) + "\n")
    out = run(home, "codex", "--cwd", home, "--known", path)
    check("Codex emits one compact event (ignoring inherited response_item compaction and deduplicating context_compacted)", events(out), [{}])
    check("Codex clears context to 0 when compacted is newer than token_count", meta_of(out).get("context"), 0)

with tempfile.TemporaryDirectory() as home:
    slug = "--" + re.sub(r"[\\/:]", "-", home.lstrip("\\/")) + "--"
    lines = [
        {"type": "session", "cwd": home, "timestamp": "2026-12-14T00:00:01Z"},
        {"type": "message", "timestamp": "2026-12-14T00:00:02Z", "message": {"role": "user", "content": [{"type": "text", "text": "hi"}]}},
        {"type": "message", "timestamp": "2026-12-14T00:00:03Z", "message": {"role": "assistant", "model": "m1", "content": [{"type": "text", "text": "ok"}], "usage": {"input": 200000, "output": 50, "cacheRead": 0, "cacheWrite": 0}}},
        {"type": "compaction", "id": "c1", "timestamp": "2026-12-14T00:00:04Z", "summary": "sum", "tokensBefore": 245872},
    ]
    path = write(home, f".pi/agent/sessions/{slug}/s1.jsonl", "\n".join(json.dumps(x, separators=(",", ":")) for x in lines) + "\n")
    out = run(home, "pi", "--cwd", home, "--known", path)
    check("Pi emits compact event with tokensBefore", events(out), [{"pre": 245872}])
    check("Pi clears context to 0 when compaction is newer than last reply", meta_of(out).get("context"), 0)

with tempfile.TemporaryDirectory() as home:
    db = os.path.join(home, ".local", "share", "opencode", "opencode.db")
    os.makedirs(os.path.dirname(db), exist_ok=True)
    con = sqlite3.connect(db)
    con.execute("create table session_v2 (id text primary key, parent_id text, directory text, time_updated integer)")
    con.execute("create table session_message (id text primary key, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)")
    con.execute("insert into session_v2 values ('ses_1', null, ?, 2000)", (home,))
    con.execute("insert into session_message values ('m1', 'ses_1', 'user', 1, 1000, 1000, ?)", (json.dumps({"text": "hi"}),))
    con.execute("insert into session_message values ('m2', 'ses_1', 'assistant', 2, 1100, 1100, ?)", (json.dumps({"model": {"id": "m"}, "tokens": {"input": 80000, "output": 10}, "content": [{"type": "text", "text": "ok"}]}),))
    con.execute("insert into session_message values ('m3', 'ses_1', 'compaction', 3, 1200, 1200, ?)", (json.dumps({"status": "running", "reason": "manual"}),))
    con.commit()
    running = run(home, "opencode", "--cwd", home, "--known", db + "#ses_1")
    check("OpenCode flags meta.compacting while a compaction row is still running", meta_of(running).get("compacting"), True)
    check("OpenCode doesn't emit a completed compact event while still running", events(running), [])
    con.execute("update session_message set data = ? where id = 'm3'", (json.dumps({"status": "completed", "reason": "manual", "summary": "done"}),))
    con.commit(); con.close()
    done = run(home, "opencode", "--cwd", home, "--known", db + "#ses_1")
    check("OpenCode emits compact event with reason once completed", events(done), [{"trigger": "manual"}])
    check("OpenCode clears context to 0 after compaction", meta_of(done).get("context"), 0)

with tempfile.TemporaryDirectory() as home:
    lines = [
        {"step_index": 1, "type": "USER_INPUT", "status": "DONE", "created_at": "2026-12-14T00:00:01Z", "content": "<USER_REQUEST>hi</USER_REQUEST>"},
        {"step_index": 2, "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-14T00:00:02Z", "content": "ok", "model": "gemini-4-hydrogen-high", "input_tokens": 500000, "cache_read_tokens": 0, "output_tokens": 20},
        {"step_index": 3, "type": "USER_INPUT", "status": "DONE", "created_at": "2026-12-14T00:00:03Z", "content": "<USER_REQUEST>\n/compact\n</USER_REQUEST>"},
        {"step_index": 4, "type": "CHECKPOINT", "source": "SYSTEM", "status": "RUNNING", "created_at": "2026-12-14T00:00:03Z", "content": ""},
    ]
    path = write(home, ".gemini/antigravity-cli/brain/cid1/.system_generated/logs/transcript_full.jsonl", "\n".join(json.dumps(x) for x in lines) + "\n")
    running = run(home, "antigravity", "--cwd", home, "--known", path)
    check("Antigravity flags meta.compacting while CHECKPOINT isn't DONE", meta_of(running).get("compacting"), True)
    lines[3] = {"step_index": 4, "type": "CHECKPOINT", "source": "SYSTEM", "status": "DONE", "created_at": "2026-12-14T00:00:04Z", "input_tokens": 2717, "cache_read_tokens": 511496, "output_tokens": 6786, "content": "# Resuming from a compaction"}
    write(home, ".gemini/antigravity-cli/brain/cid1/.system_generated/logs/transcript_full.jsonl", "\n".join(json.dumps(x) for x in lines) + "\n")
    done = run(home, "antigravity", "--cwd", home, "--known", path)
    check("Antigravity emits compact event with pre-compaction tokens once DONE", events(done), [{"pre": 514213}])
    check("Antigravity drops the bare /compact user bubble once CHECKPOINT lands", messages(done), [("user", "hi"), ("assistant", "ok")])
    check("Antigravity clears context to 0 after CHECKPOINT", meta_of(done).get("context"), 0)

with tempfile.TemporaryDirectory() as home:
    db = os.path.join(home, ".hermes", "state.db")
    os.makedirs(os.path.dirname(db), exist_ok=True)
    con = sqlite3.connect(db)
    con.execute("create table sessions (id text primary key, source text, parent_session_id text, started_at real, last_activity_at real, model text)")
    con.execute("create table messages (id integer primary key, session_id text, role text, content text, tool_call_id text, tool_calls text, timestamp real, token_count integer, reasoning text, reasoning_content text, active integer default 1)")
    con.execute("insert into sessions values ('s1', 'local', null, 1000, 1100, 'm')")
    con.execute("insert into messages (session_id, role, content, timestamp, active) values ('s1', 'user', 'early', 1001, 0)")
    con.execute("insert into messages (session_id, role, content, timestamp, active) values ('s1', 'user', '[CONTEXT COMPACTION — REFERENCE ONLY] summary', 1002, 1)")
    con.execute("insert into messages (session_id, role, content, timestamp, active) values ('s1', 'assistant', 'resumed', 1003, 1)")
    con.commit(); con.close()
    out = run(home, "hermes", "--known", db + "#s1")
    check("Hermes turns [CONTEXT COMPACTION ...] into a compact event without duplicating on active flip", events(out), [{}])
    check("Hermes hides the raw handoff prompt from user bubbles", messages(out), [("user", "early"), ("assistant", "resumed")])

sys.exit(1 if failed else 0)
