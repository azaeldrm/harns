// Every repo shell script (dev tooling and cloud flows) at least parses.
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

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
const dirs = ["scripts", "app/scripts", "app/e2e", "dev/test-sshd"];
for (const d of dirs) {
  for (const f of readdirSync(join(root, d)).filter((n) => n.endsWith(".sh"))) {
    test(`${d}/${f} parses`, { skip: bash ? false : "bash not found (install Git for Windows)" }, () => {
      const r = spawnSync(bash, ["-n", join(root, d, f)]);
      assert.equal(r.status, 0, String(r.stderr));
    });
  }
}
