"""What each harness's session runs with before its first message, as the reader reports it (META) from where the
harness itself keeps it then: Claude Code's settings (with its model catalog's window), Codex's config and thread
settings, Pi's settings, Hermes's config.yaml and agy's settings.json; and a brief read, which reports only that."""
import json, os, re, subprocess, sys, tempfile, urllib.parse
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
    """Writes `text` to `rel` under `home`, making its folders."""
    path = os.path.join(home, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f: f.write(text)
    return path


def run(home, app, *extra, env=None):
    """The reader's tagged output for an `app` terminal with `home` as the home folder, as (tag, value) pairs."""
    run_env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "HERMES_HOME")}
    run_env.update(HOME=home, USERPROFILE=home, PATH=os.path.join(home, "no-bin"), **(env or {}))
    args = [sys.executable, "-I", str(reader), "--app", app, "--created", "1000", *extra]
    out = subprocess.run(args, capture_output=True, text=True, env=run_env).stdout
    return [(l.split("|", 1)[0], urllib.parse.unquote(l.split("|", 1)[1]) if "|" in l else "") for l in out.splitlines() if l]


def meta(home, app, *extra, env=None, keys=("model", "effort", "mode", "window")):
    """What the reader reports a session starts with (META's `start`, only `keys`), and its NOTE."""
    out = run(home, app, *extra, env=env)
    found = next((json.loads(v) for t, v in out if t == "META"), {}).get("start", {})
    return {k: found[k] for k in keys if k in found}, next((v for t, v in out if t == "NOTE"), "")


with tempfile.TemporaryDirectory() as home:
    project = os.path.join(home, "work")
    write(home, ".claude/settings.json", json.dumps({"model": "opus", "effortLevel": "high"}))
    got, note = meta(home, "claude-code", "--cwd", project)
    check("Claude Code before its log: model and effort from its settings", got, {"model": "opus", "effort": "high"})
    check("and the note still says it's waiting", note.startswith("Waiting for this"), True)
    write(home, "work/.claude/settings.json", json.dumps({"model": "sonnet"}))
    write(home, "work/.claude/settings.local.json", json.dumps({"effortLevel": "low"}))
    got, _ = meta(home, "claude-code", "--cwd", project)
    check("a project's settings come first, its settings.local.json before its settings.json", got, {"model": "sonnet", "effort": "low"})

with tempfile.TemporaryDirectory() as home:
    write(home, ".claude/cache/model-catalog/x-cc.json", json.dumps({"catalog": {"config": {"models": [
        {"id": "claude-opus-5", "runtime": {"max_input_tokens": 200000}},
        {"id": "claude-opus-5-5", "runtime": {"max_input_tokens": 1000000}},
        {"id": "claude-haiku-4-5-20251001", "runtime": {"max_input_tokens": 200000}}]}}}))
    project = os.path.join(home, "work")
    logs = os.path.join(home, ".claude", "projects", re.sub(r"[^A-Za-z0-9]", "-", project))
    write(home, ".claude/sessions/4242.json", json.dumps({"pid": 4242, "sessionId": "s1", "cwd": project}))
    reply = {"type": "assistant", "sessionId": "s1", "cwd": project, "uuid": "u2", "parentUuid": "u1", "message": {
        "id": "m1", "role": "assistant", "model": "claude-opus-5-5", "content": [{"type": "text", "text": "hi"}],
        "usage": {"input_tokens": 1000, "cache_read_input_tokens": 9000, "cache_creation_input_tokens": 0}}}
    ask = {"type": "user", "sessionId": "s1", "cwd": project, "uuid": "u1", "parentUuid": None, "message": {"role": "user", "content": "hello"}}
    write(home, os.path.relpath(os.path.join(logs, "s1.jsonl"), home).replace(os.sep, "/"), json.dumps(ask, separators=(",", ":")) + "\n" + json.dumps(reply, separators=(",", ":")) + "\n")
    out = run(home, "claude-code", "--cwd", project, "--hint", "4242", "--brief")
    found = next((json.loads(v) for t, v in out if t == "META"), {})
    check("a logged Claude Code reply: its window from Claude Code's own model catalog (the longest id it starts with)",
          (found.get("model"), found.get("window"), found.get("context")), ("claude-opus-5-5", 1000000, 10000))
    check("a brief read reports what it runs with and no messages", [t for t, _ in out if t in ("M", "C", "O", "R")], [])
    write(home, ".claude/settings.json", json.dumps({"model": "sonnet", "effortLevel": "high"}))
    path, size = os.path.join(logs, "s1.jsonl"), os.path.getsize(os.path.join(logs, "s1.jsonl"))
    again = ("claude-code", "--cwd", project, "--hint", "4242", "--known", path, "--offset")
    check("a later read with nothing new reports nothing: settings never stand in for what the session runs with",
          [t for t, _ in run(home, *again, str(size)) if t == "META"], [])
    boundary = {"type": "system", "subtype": "compact_boundary", "sessionId": "s1", "uuid": "u3", "parentUuid": None, "content": "Conversation compacted"}
    with open(os.path.join(logs, "s1.jsonl"), "a", encoding="utf-8") as f: f.write(json.dumps(boundary, separators=(",", ":")) + "\n")
    later = next((json.loads(v) for t, v in run(home, *again, str(size)) if t == "META"), {})
    check("a later read of a compaction clears the count a client holds", later, {"context": 0})
    found = next((json.loads(v) for t, v in run(home, "claude-code", "--cwd", project, "--hint", "4242", "--brief") if t == "META"), {})
    check("after a compaction, a context of 0 until the next reply says it (the model stays)",
          (found.get("model"), found.get("context")), ("claude-opus-5-5", 0))

with tempfile.TemporaryDirectory() as home:
    write(home, ".codex/config.toml", 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "low"\n\n[tui]\nmodel = "not-this"\n')
    got, _ = meta(home, "codex", "--cwd", home)
    check("Codex before its session file: model and effort from config.toml's top level", got, {"model": "gpt-6.1-sol", "effort": "low"})

with tempfile.TemporaryDirectory() as home:
    write(home, ".pi/agent/settings.json", json.dumps({"defaultProvider": "llama.cpp", "defaultModel": "deepseek-v4.1-flash", "defaultThinkingLevel": "high"}))
    got, _ = meta(home, "pi", "--cwd", home, keys=("model", "effort"))
    check("Pi before its session file: settings.json's defaults for new sessions", got, {"model": "deepseek-v4.1-flash", "effort": "high"})

with tempfile.TemporaryDirectory() as home:
    hermes = os.path.join(home, "hermes-home")
    write(home, "hermes-home/state.db", "")
    write(home, "hermes-home/config.yaml", "model:\n  provider: custom\n  base_url: http://x:1/v1\n  default: deepseek-v4.1-flash\nagent:\n  default: other\n")
    got, _ = meta(home, "hermes", "--cwd", home, env={"HERMES_HOME": hermes})
    check("Hermes before its session: model.default from its home's config.yaml", got, {"model": "deepseek-v4.1-flash"})

with tempfile.TemporaryDirectory() as home:
    write(home, ".gemini/antigravity-cli/settings.json", json.dumps({"model": "Gemini 4 Hydrogen (High)"}))
    got, _ = meta(home, "antigravity", "--cwd", home)
    check("agy before its log: settings.json's model as the log's ids write it, with its effort",
          got, {"model": "gemini-4-hydrogen-high", "effort": "high"})

with tempfile.TemporaryDirectory() as home:
    got, note = meta(home, "claude-code", "--cwd", home)
    check("nothing kept anywhere: no META, the same waiting note", (got, note.startswith("Waiting for this")), ({}, True))

sys.exit(1 if failed else 0)
