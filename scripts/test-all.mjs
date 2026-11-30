// Runs every workspace's tests that exist, in order, and fails on the first failure.
// harns-layout's own `npm test` already runs scripts/package.py --check.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// npm is npm.cmd on Windows, which spawnSync only finds through a shell
const shell = process.platform === "win32";
const workspaces = JSON.parse(readFileSync(`${root}package.json`, "utf8")).workspaces;
let ran = 0;
for (const ws of workspaces) {
  const pkg = `${root}${ws}/package.json`;
  if (!existsSync(pkg)) continue;
  if (!JSON.parse(readFileSync(pkg, "utf8")).scripts?.test) continue;
  console.log(`\n── ${ws} ──`);
  const r = spawnSync("npm", ["test", "-w", ws], { cwd: root, stdio: "inherit", shell });
  if (r.status !== 0) process.exit(r.status ?? 1);
  ran++;
}
// Repo tooling tests (cloud budget log, dev scripts), outside any workspace's own suite.
console.log("\n── tooling ──");
const tools = spawnSync("node", ["--test", "app/scripts/*.test.mjs", "scripts/*.test.mjs"], { cwd: root, stdio: "inherit", shell });
if (tools.status !== 0) process.exit(tools.status ?? 1);
console.log(`\nAll ${ran} workspace test suites and the tooling tests passed.`);
