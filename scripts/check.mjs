// The one gate, here and in CI (.github/workflows/check.yml): lint, types and every test suite that runs without a
// phone, an SSH host or an emulator. Every step runs even after one fails, and the run ends by naming the failures.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { guard } from "./guard.mjs";
import { skipNote, withoutRoar } from "./roar.mjs";

await guard();

const root = fileURLToPath(new URL("..", import.meta.url));
const windows = process.platform === "win32";
const modules = readdirSync(`${root}app/modules`).filter((m) => existsSync(`${root}app/modules/${m}/jvm/settings.gradle.kts`));
const steps = [
  { name: "lint (JS, TS)", cmd: "npm", args: ["run", "lint:js"] },
  { name: "lint (Python)", cmd: "npm", args: ["run", "lint:python"] },
  { name: "lint (comments)", cmd: "npm", args: ["run", "lint:comments"] },
  { name: "generated icons", cmd: "node", args: ["app/scripts/gen-icons.mjs", "--check"] },
  { name: "types", cmd: "npm", args: ["run", "typecheck", "-w", "app"], roar: true },
  { name: "tests", cmd: "npm", args: ["test"] },
  { name: "release bundle", cmd: "node", args: ["scripts/release-bundle.mjs"], roar: true },
  ...modules.map((m) => ({ name: `Kotlin tests (${m})`, cmd: windows ? "gradlew.bat" : "./gradlew", args: ["test", "--console=plain"], cwd: `${root}app/modules/${m}/jvm` })),
];

// these switch on the tests that reach a real machine
const { HC_TEST_HOST: _host, HARNS_TEST_SSHD: _sshd, ...env } = process.env;
const failed = [];
for (const s of steps) {
  console.log(`\n━━ ${s.name} ━━`);
  if (s.roar && withoutRoar()) { console.log(skipNote(s.name)); continue; }
  const r = spawnSync(s.cmd, s.args, { cwd: s.cwd ?? root, env, stdio: "inherit", shell: windows });
  if (r.error) console.error(r.error.message);
  if (r.status !== 0) failed.push(s.name);
}
console.log(failed.length ? `\nCheck failed: ${failed.join(", ")} (of ${steps.length} steps).` : `\nCheck passed: all ${steps.length} steps.`);
process.exit(failed.length ? 1 : 0);
