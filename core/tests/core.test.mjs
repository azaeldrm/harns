/** The core workspace: what moved here stays importable, pure and equal to what the layout ships. */
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const CORE = fileURLToPath(new URL("..", import.meta.url));
/** import() takes a file URL on Windows, and python3 there is the Store stub */
const load = (p) => import(pathToFileURL(p).href);
const PYTHON = process.platform === "win32" ? "python" : "python3";
const LAYOUT = join(CORE, "..", "harns-layout");
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === "__pycache__" ? [] : walk(p)) : [p];
});
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

test("model and probe modules import without herdr or gpui-kit", async () => {
  const files = [...walk(join(CORE, "model")), ...walk(join(CORE, "probes"))].filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 20, `found ${files.length} modules`);
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /from\s+["'](herdr|gpui-kit|gpui-base)["']/, relative(CORE, f));
    await load(f);
  }
});

test("workState gives the same state for each key as before the move", async () => {
  const { workState } = await load(join(CORE, "model", "orb-states.js"));
  const expected = JSON.parse(readFileSync(join(CORE, "tests", "fixtures", "work-state.json"), "utf8"));
  for (const [key, state] of Object.entries(expected)) assert.equal(workState(key), state, key);
});

test("the readers' manifest lists every reader, and the joined bundle compiles", () => {
  const manifest = JSON.parse(readFileSync(join(CORE, "readers", "manifest.json"), "utf8"));
  const listed = Array.isArray(manifest) ? manifest : manifest.order ?? manifest.files ?? Object.values(manifest).flat();
  const onDisk = readdirSync(join(CORE, "readers")).filter((f) => f.endsWith(".py"));
  for (const f of onDisk) assert.ok(listed.includes(f), `${f} missing from manifest`);
  const bundle = listed.map((f) => readFileSync(join(CORE, "readers", f), "utf8")).join("\n");
  const r = spawnSync(PYTHON, ["-c", "import sys; compile(sys.stdin.read(), 'reader', 'exec')"], { input: bundle });
  assert.equal(r.status, 0, String(r.stderr));
});

test("the three themes have the same keys, and equal the desktop theme files", () => {
  const t = JSON.parse(readFileSync(join(CORE, "tokens", "themes.json"), "utf8"));
  const files = { mono: "harness.json", harns: "harness-color.json", lively: "harness-lively.json" };
  const keys = (o) => Object.keys(o).sort().join(",");
  for (const [name, file] of Object.entries(files)) {
    const theme = t.themes[name];
    assert.equal(keys(theme.colors), keys(t.themes.mono.colors), `${name} colour keys`);
    assert.equal(keys(theme.app), keys(t.themes.mono.app), `${name} app keys`);
    const desktop = JSON.parse(readFileSync(join(LAYOUT, "layouts", "harns", "themes", file), "utf8"));
    assert.deepEqual(theme.colors, desktop.colors, `${name} colours match ${file}`);
    assert.deepEqual(theme.ansi, desktop.ansi, `${name} ansi matches ${file}`);
  }
});

test("the orb engine resolves presets 20 and 64 for every state harns shows", async () => {
  const { resolvePreset, MODE_FRAMES } = await load(join(CORE, "orbs", "thinking-orbs", "engine.es.js"));
  for (const state of ["working", "searching", "solving", "connecting", "weaving", "listening", "breathing", "shaping"]) {
    for (const size of [20, 64]) {
      const p = resolvePreset(state, size);
      const { dots } = MODE_FRAMES[p.mode](size, 1.5 * p.speed, p.opts);
      assert.ok(dots.length > 0, `${state}@${size} draws dots`);
    }
  }
});

test("no file under harns-layout/src duplicates a file in core, but licences, which travel with what was made from their code", () => {
  if (!existsSync(join(LAYOUT, "src"))) return;
  const coreHashes = new Map(walk(CORE).filter((f) => !/[\\/]tests[\\/]/.test(f) && !f.endsWith("package.json") && !f.endsWith("README.md")).map((f) => [sha(f), relative(CORE, f)]));
  const dupes = walk(join(LAYOUT, "src")).filter((f) => coreHashes.has(sha(f)) && !/[\\/]LICENSE[^\\/]*$/.test(f))
    .map((f) => `${relative(LAYOUT, f)} = core/${coreHashes.get(sha(f))}`);
  assert.deepEqual(dupes, []);
});

test("the generated hc types are current and cover every method harns uses (SPEC §6.1)", () => {
  const r = spawnSync("node", [join(CORE, "scripts", "gen-hc-types.mjs"), "--check"]);
  assert.equal(r.status, 0, String(r.stderr));
  const types = readFileSync(join(CORE, "hc", "hc-api.generated.d.ts"), "utf8");
  for (const m of ["hello", "events.subscribe", "terminal.list", "terminal.get", "terminal.run", "terminal.send", "terminal.keys",
    "terminal.interrupt", "terminal.kill", "terminal.rm", "terminal.label", "terminal.read", "terminal.attach", "terminal.put",
    "machine.exec", "file.read", "doc.get"]) assert.ok(types.includes(`"${m}": {`), m);
});

test("the reader bundle is current, decompresses to each mode's manifest-order sources, runs cleanly, and fits one argument", async () => {
  const r = spawnSync("node", [join(CORE, "scripts", "bundle-readers.mjs"), "--check"]);
  assert.equal(r.status, 0, String(r.stderr));
  const { READER_ZLIB_B64, SKILLS_ZLIB_B64, DAEMON_ZLIB_B64 } = await load(join(CORE, "bundles", "reader.generated.js"));
  const { readerFiles, compressProgram, readerFromFolder, compressedReader, readerProgram } = await load(join(CORE, "model", "chat", "session.js"));
  const { inflateSync } = await import("node:zlib");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const order = JSON.parse(readFileSync(join(CORE, "readers", "manifest.json"), "utf8"));
  const read = (f) => readFileSync(join(CORE, "readers", f), "utf8");
  const inflate = (b64) => inflateSync(Buffer.from(b64, "base64")).toString("utf8");
  assert.deepEqual(readerFiles(order, "poll"), order.filter((f) => f !== "skills.py" && f !== "codex_daemon.py"));
  assert.deepEqual(readerFiles(order, "skills"), order.filter((f) => f !== "codex_daemon.py"));
  assert.deepEqual(readerFiles(order, "daemon"), ["common.py", "codex_daemon.py", "main.py"]);
  for (const [mode, b64] of [["poll", READER_ZLIB_B64], ["skills", SKILLS_ZLIB_B64], ["daemon", DAEMON_ZLIB_B64]]) {
    const expected = readerFiles(order, mode).map(read).join("\n");
    const got = inflate(b64);
    assert.equal(got, expected, `${mode} bundle matches manifest order`);
    assert.ok(b64.length < 128 * 1024 - 4096, `${mode} fits Linux's 128 KB per-argument limit with room to spare`);
    const comp = spawnSync(PYTHON, ["-c", "import sys; compile(sys.stdin.read(), 'reader', 'exec')"], { input: got });
    assert.equal(comp.status, 0, `${mode} compiles: ${String(comp.stderr)}`);
  }
  const pollText = inflate(READER_ZLIB_B64);
  const skillsText = inflate(SKILLS_ZLIB_B64);
  const daemonText = inflate(DAEMON_ZLIB_B64);
  assert.ok(!pollText.includes(read("skills.py")) && !pollText.includes(read("codex_daemon.py")), "poll bundle omits skills.py and codex_daemon.py");
  assert.ok(skillsText.includes(read("skills.py")) && !skillsText.includes(read("codex_daemon.py")), "skills bundle includes skills.py and omits codex_daemon.py");
  assert.ok(daemonText.includes(read("codex_daemon.py")) && !daemonText.includes(read("skills.py")) && !daemonText.includes(read("claude_code.py")), "daemon bundle includes codex_daemon.py and omits skills/polling readers");
  for (const bad of ["bogus", "toString"]) {
    assert.throws(() => readerFiles(order, bad), /unknown reader mode/);
    assert.throws(() => compressProgram("L3RtcA==", bad), /unknown reader mode/);
    assert.throws(() => readerFromFolder("L3RtcA==", bad), /unknown reader mode/);
  }
  const tmp = mkdtempSync(join(tmpdir(), "harns-core-readers-"));
  try {
    const skillDir = join(tmp, "proj", ".h", "skills", "demo");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), "---\nname: demo\ndescription: Demo skill\n---\nbody\n");
    const skillsScript = join(tmp, "skills.py");
    const daemonScript = join(tmp, "daemon.py");
    writeFileSync(skillsScript, readerProgram(compressedReader(SKILLS_ZLIB_B64)));
    writeFileSync(daemonScript, readerProgram(compressedReader(DAEMON_ZLIB_B64)));
    const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, CODEX_HOME: tmp };
    const skillsRun = spawnSync(PYTHON, [skillsScript, "--app", "pi", "--cwd", join(tmp, "proj"), "--skills", JSON.stringify({ user: [], project: [".h/skills"], skip: [] })], { env, encoding: "utf8" });
    assert.equal(skillsRun.status, 0, skillsRun.stderr);
    assert.ok(skillsRun.stdout.includes("S|demo|Demo%20skill|project"), skillsRun.stdout);
    const daemonRun = spawnSync(PYTHON, [daemonScript, "--app", "codex", "--daemon", JSON.stringify({ op: "pending", thread: "t1" })], { env, encoding: "utf8" });
    assert.equal(daemonRun.status, 0, daemonRun.stderr);
    const dLine = daemonRun.stdout.split(/\r?\n/).find((l) => l.startsWith("DAEMON|"));
    assert.ok(dLine, daemonRun.stdout);
    assert.equal(JSON.parse(decodeURIComponent(dLine.slice(7))).open, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the harness adapters are pure and name their readers", async () => {
  for (const [file, reader] of [["claude-code", "claude-code"], ["codex", "codex"], ["pi", "pi"], ["opencode", "opencode"], ["hermes", "hermes"]]) {
    const mod = await load(join(CORE, "model", "harnesses", `${file}.js`));
    const h = Object.values(mod).find((v) => v && typeof v === "object" && v.reader);
    assert.equal(h?.reader, reader, file);
  }
});
