// Every shell script the repository holds (dev tooling, cloud flows, the desktop mods' helpers) at least parses.
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));

/** bash on PATH, else Git for Windows' own (Git\bin\bash.exe, which its installer leaves off PATH); null if neither. */
function findBash() {
  if (spawnSync("bash", ["--version"]).status === 0) return "bash";
  if (process.platform !== "win32") return null;
  const exec = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout?.trim(); // <Git>/mingw64/libexec/git-core
  const bash = exec ? join(dirname(dirname(dirname(exec))), "bin", "bash.exe") : null;
  return bash && existsSync(bash) ? bash : null;
}
const bash = findBash();
// the listings' copies (harns-layout/layouts/**/mods, harns-layout/mods) are package.py's output of harns-layout/src
const generated = /^harns-layout\/(layouts\/[^/]+\/)?mods\//;
const scripts = execFileSync("git", ["ls-files", "-z", "*.sh"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((f) => f && !generated.test(f) && existsSync(join(root, f)));
for (const f of scripts) {
  test(`${f} parses`, { skip: bash ? false : "bash not found (install Git for Windows)" }, () => {
    const r = spawnSync(bash, ["-n", join(root, f)]);
    assert.equal(r.status, 0, String(r.stderr));
  });
}
