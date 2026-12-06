"""What each harness's session runs with before its first message, as the reader reports it (META) from where the
harness keeps it then: Claude Code's and Pi's relay snapshots, Codex's thread settings and config, Pi's settings,
Hermes's config.yaml and agy's settings.json."""
import json, os, subprocess, sys, tempfile, urllib.parse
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


def meta(home, app, *extra, env=None):
    """The META the reader reports for an `app` terminal t9 with `home` as the home folder, and its PATH and NOTE."""
    run_env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "HERMES_HOME")}
    run_env.update(HOME=home, USERPROFILE=home, PATH=os.path.join(home, "no-bin"), **(env or {}))
    args = [sys.executable, "-I", str(reader), "--app", app, "--address", "homelab/t9", "--created", "1000", "--cwd", home, *extra]
    out = subprocess.run(args, capture_output=True, text=True, env=run_env).stdout
    tags = {l.split("|", 1)[0]: urllib.parse.unquote(l.split("|", 1)[1]) for l in out.splitlines() if "|" in l}
    found = json.loads(tags["META"]) if "META" in tags else {}
    found.pop("models", None)
    return found, tags.get("PATH", ""), tags.get("NOTE", "")


with tempfile.TemporaryDirectory() as home:
    write(home, ".config/harness/context/t9.claude.json", json.dumps({"address": "t9", "tool": "claude", "percent": None,
                                                                      "model": "claude-opus-5-5", "effort": "medium"}))
    got, path, note = meta(home, "claude-code")
    check("Claude Code before its log: model and effort from its status line's snapshot",
          (got, path), ({"model": "claude-opus-5-5", "effort": "medium"}, ""))
    check("and the note still says it's waiting", note.startswith("Waiting for this"), True)
    got, _, _ = meta(home, "claude-code", "--address", "homelab/t8")
    check("another terminal's snapshot isn't this one's", got, {})

with tempfile.TemporaryDirectory() as home:
    write(home, ".codex/config.toml", 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "low"\n\n[tui]\nmodel = "not-this"\n')
    got, _, _ = meta(home, "codex")
    check("Codex before its session file: model and effort from config.toml's top level", got, {"model": "gpt-6.1-sol", "effort": "low"})

with tempfile.TemporaryDirectory() as home:
    write(home, ".config/harness/context/t9.pi.json", json.dumps({"address": "t9", "tool": "pi", "percent": 0.0, "model": "deepseek-v4.1-flash",
                                                                  "provider": "llama.cpp", "thinkingLevel": "high"}))
    write(home, ".pi/agent/settings.json", json.dumps({"defaultProvider": "llama.cpp", "defaultModel": "glm-5.3-flash", "defaultThinkingLevel": "low"}))
    got, _, _ = meta(home, "pi")
    check("Pi before its session file: model and thinking level from its extension's snapshot",
          {k: got.get(k) for k in ("model", "effort")}, {"model": "deepseek-v4.1-flash", "effort": "high"})
    os.remove(os.path.join(home, ".config", "harness", "context", "t9.pi.json"))
    got, _, _ = meta(home, "pi")
    check("Pi without a snapshot: settings.json's defaults for new sessions",
          {k: got.get(k) for k in ("model", "effort")}, {"model": "glm-5.3-flash", "effort": "low"})

with tempfile.TemporaryDirectory() as home:
    hermes = os.path.join(home, "hermes-home")
    write(home, "hermes-home/state.db", "")
    write(home, "hermes-home/config.yaml", "model:\n  provider: custom\n  base_url: http://x:1/v1\n  default: deepseek-v4.1-flash\nagent:\n  default: other\n")
    got, _, _ = meta(home, "hermes", env={"HERMES_HOME": hermes})
    check("Hermes before its session: model.default from its home's config.yaml", got, {"model": "deepseek-v4.1-flash"})

with tempfile.TemporaryDirectory() as home:
    write(home, ".gemini/antigravity-cli/settings.json", json.dumps({"model": "Gemini 4 Hydrogen (High)"}))
    got, _, _ = meta(home, "antigravity")
    check("agy before its log: settings.json's model as the log's ids write it, with its effort",
          got, {"model": "gemini-4-hydrogen-high", "effort": "high"})

with tempfile.TemporaryDirectory() as home:
    got, path, note = meta(home, "claude-code")
    check("nothing kept anywhere: no META, the same waiting note", (got, path, note.startswith("Waiting for this")), ({}, "", True))

sys.exit(1 if failed else 0)
