// Runs ruff (ruff.toml) over the repo's Python, then over the session readers joined in manifest.json order: they ship
// as one program, so a name one file defines and another uses is right, and a name two files define is not.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const version = /required-version = "==(.+)"/.exec(readFileSync(`${root}ruff.toml`, "utf8"))[1];
const runner = [["uvx", `ruff@${version}`], ["pipx", "run", `ruff==${version}`], ["ruff"]]
  .find(([exe, ...args]) => spawnSync(exe, [...args, "--version"]).status === 0);
if (!runner) { console.error(`ruff ${version} not found: install uv or pipx (they fetch it), or ruff ${version} itself`); process.exit(1); }
const ruff = (args, options) => spawnSync(runner[0], [...runner.slice(1), "check", ...args], { cwd: root, encoding: "utf8", ...options });

const tree = ruff(["."], { stdio: "inherit" });

const dir = "core/readers/";
const lines = [];
const parts = JSON.parse(readFileSync(`${root}${dir}manifest.json`, "utf8")).map((file) => {
  const text = readFileSync(`${root}${dir}${file}`, "utf8");
  lines.push(...text.split("\n").map((_, i) => `${dir}${file}:${i + 1}`));
  return text;
});
const joined = ruff(["--output-format", "json", "--stdin-filename", "reader.py", "-"], { input: parts.join("\n") });
let found;
try { found = JSON.parse(joined.stdout); } catch { console.error(joined.stderr || joined.stdout); process.exit(1); }
for (const f of found) console.error(`${lines[f.location.row - 1]}: ${f.code ?? "syntax"} ${f.message} (readers joined)`);
if (!found.length) console.log(`The ${parts.length} readers joined: all checks passed!`);
process.exit(tree.status === 0 && joined.status === 0 ? 0 : 1);
