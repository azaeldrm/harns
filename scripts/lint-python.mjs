// Runs ruff (ruff.toml) over the repo's Python, then over the session readers joined in manifest.json order: they ship
// as one program, so a name one file defines and another uses is right, and a name two files define is not. Then over
// the Python core/ keeps in JavaScript strings (scripts/embedded-python.mjs), which no .py file holds.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EMBEDDED } from "./embedded-python.mjs";
import { readerFiles } from "../core/model/chat/session.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const version = /required-version = "==(.+)"/.exec(readFileSync(`${root}ruff.toml`, "utf8"))[1];
const runner = [["uvx", `ruff@${version}`], ["pipx", "run", `ruff==${version}`], ["ruff"]]
  .find(([exe, ...args]) => spawnSync(exe, [...args, "--version"]).status === 0);
if (!runner) { console.error(`ruff ${version} not found: install uv or pipx (they fetch it), or ruff ${version} itself`); process.exit(1); }
const ruff = (args, options) => spawnSync(runner[0], [...runner.slice(1), "check", ...args], { cwd: root, encoding: "utf8", ...options });

const tree = ruff(["."], { stdio: "inherit" });

const dir = "core/readers/";
const order = JSON.parse(readFileSync(`${root}${dir}manifest.json`, "utf8"));
let joinedOk = true;
for (const mode of ["all", "poll", "skills", "daemon"]) {
  const lines = [];
  const parts = readerFiles(order, mode).map((file) => {
    const text = readFileSync(`${root}${dir}${file}`, "utf8");
    lines.push(...text.split("\n").map((_, i) => `${dir}${file}:${i + 1}`));
    return text;
  });
  const joined = ruff(["--output-format", "json", "--stdin-filename", `reader-${mode}.py`, "-"], { input: parts.join("\n") });
  let rawFound;
  try { rawFound = JSON.parse(joined.stdout); } catch { console.error(joined.stderr || joined.stdout); process.exit(1); }
  const found = mode === "daemon"
    ? rawFound.filter((f) => !(f.code === "F401" && lines[f.location.row - 1] === "core/readers/common.py:1" && f.message === "`glob` imported but unused"))
    : rawFound;
  for (const f of found) console.error(`${lines[f.location.row - 1]}: ${f.code ?? "syntax"} ${f.message} (readers joined: ${mode})`);
  if (found.length || (joined.status !== 0 && !rawFound.length)) {
    if (!found.length) console.error(joined.stderr || `ruff exited ${joined.status} (readers joined: ${mode})`);
    joinedOk = false;
  } else console.log(`The ${parts.length} readers joined (${mode}): all checks passed!`);
}
let embeddedOk = true;
for (const [name, program] of Object.entries(EMBEDDED)) {
  const r = ruff(["--output-format", "json", "--stdin-filename", "embedded.py", "-"], { input: program });
  let issues;
  try { issues = JSON.parse(r.stdout); } catch { console.error(`${name}: ${r.stderr || r.stdout}`); embeddedOk = false; continue; }
  const text = program.split("\n");
  for (const f of issues) console.error(`${name}, line ${f.location.row} (${(text[f.location.row - 1] ?? "").trim().slice(0, 60)}): ${f.code ?? "syntax"} ${f.message}`);
  if (issues.length) embeddedOk = false;
}
if (embeddedOk) console.log(`The ${Object.keys(EMBEDDED).length} programs in JavaScript strings: all checks passed!`);
process.exit(tree.status === 0 && joinedOk && embeddedOk ? 0 : 1);
