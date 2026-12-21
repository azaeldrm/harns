// Builds the app's production JavaScript as a release does and fails if any debug path is in it: the emulator's endpoints,
// the Diagnostics and Gallery screens. (ESLint checks the trace calls.) Metro folds `__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1"`
// only where it's written out, so a flag imported from another file keeps all of it in the release.
// app/scripts/release-check.sh looks for the same in a built APK.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { guard, workers } from "./guard.mjs";

await guard();

const app = fileURLToPath(new URL("../app/", import.meta.url));
const sources = readdirSync(`${app}src`, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !f.startsWith("testing"));
const text = (f) => readFileSync(join(app, "src", f), "utf8");
const debugScreens = ["dev/Diagnostics.tsx", "dev/Gallery.tsx"];
const shipped = sources.filter((f) => !f.startsWith("dev/")).map(text).join("\n");
const phrases = (s) => [...s.matchAll(/"([^"\n]{10,})"/g)].map((m) => m[1]).filter((p) => /^[\x21-\x7e]+ [\x20-\x7e]+$/.test(p) && !/[\\/{}]/.test(p));
const devMachineSentinel = "harns-dev-machine-sentinel";
const devUserSentinel = "harns-dev-user-sentinel";
const debug = [
  "10.0.2.2", "harns-test", "debugScanDataDir", devMachineSentinel, devUserSentinel,
  ...debugScreens.flatMap((f) => phrases(text(f))).filter((p) => !shipped.includes(p)),
];
const kept = "Describe the task"; // NewAgentScreen's: in every release, so finding it shows the search works

const work = mkdtempSync(join(tmpdir(), "harns-bundle-"));
let failed = true;
try {
  const { EXPO_PUBLIC_HARNS_DEV: _dev, ...env } = process.env;
  mkdirSync(join(work, "tmp")); // Metro's cache: its own, so no other project's is touched and no stale flag is read
  const built = spawnSync("npx", ["expo", "export", "--platform", "android", "--no-bytecode", "--max-workers", String(workers()), "--output-dir", join(work, "out")],
    { cwd: app, encoding: "utf8", maxBuffer: 1 << 26, shell: process.platform === "win32", env: { ...env, EXPO_PUBLIC_HARNS_DEV_MACHINES: devMachineSentinel, EXPO_PUBLIC_HARNS_DEV_USER: devUserSentinel, CI: "1", EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1", TMPDIR: join(work, "tmp"), TEMP: join(work, "tmp") } });
  const files = built.status === 0 ? readdirSync(join(work, "out"), { recursive: true }).map(String).filter((f) => f.endsWith(".js")) : [];
  const bundle = files.map((f) => readFileSync(join(work, "out", f), "utf8")).join("\n");
  const found = debug.filter((s) => bundle.includes(s));
  if (built.status !== 0) console.error(`expo export failed:\n${built.stdout}\n${built.stderr}`);
  else if (!bundle.includes(kept)) console.error(`"${kept}" isn't in the bundle either: the search can't be trusted`);
  else if (found.length) console.error(`Debug paths in the release bundle:\n  ${found.join("\n  ")}\nWrite (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") out at each use, and require() a debug screen behind it.`);
  else { failed = false; console.log(`Release bundle clean: none of ${debug.length} debug strings (${(bundle.length / 1e6).toFixed(1)} MB)`); }
} finally { rmSync(work, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
