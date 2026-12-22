// Runs every workspace's tests that exist, then the repo tooling tests. Every suite runs even after one fails, and the
// run ends by naming the failed suites (exit 1 if any failed).
// harns-layout's own `npm test` already runs scripts/package.py --check.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { guard } from "./guard.mjs";
import { skipNote, withoutRoar } from "./roar.mjs";

await guard();

const root = fileURLToPath(new URL("..", import.meta.url));
// npm is npm.cmd on Windows, which spawnSync only finds through a shell
const shell = process.platform === "win32";
const workspaces = JSON.parse(readFileSync(`${root}package.json`, "utf8")).workspaces;
const suites = [];
for (const ws of workspaces) {
  const pkg = `${root}${ws}/package.json`;
  if (!existsSync(pkg)) continue;
  if (!JSON.parse(readFileSync(pkg, "utf8")).scripts?.test) continue;
  if (ws === "app" && withoutRoar()) { console.log(skipNote("the app's tests")); continue; }
  suites.push({ name: ws, cmd: "npm", args: ["test", "-w", ws] });
}
// Repo tooling tests (cloud budget log, dev scripts), outside any workspace's own suite.
suites.push({ name: "tooling", cmd: "node", args: ["--test", "app/scripts/*.test.mjs", "scripts/*.test.mjs"] });

const failed = [];
for (const s of suites) {
  console.log(`\n── ${s.name} ──`);
  const r = spawnSync(s.cmd, s.args, { cwd: root, stdio: "inherit", shell });
  if (r.status !== 0) failed.push(s.name);
}
if (failed.length) {
  console.log(`\nFailed: ${failed.join(", ")} (of ${suites.length} suites).`);
  process.exit(1);
}
console.log(`\nAll ${suites.length} test suites passed.`);
