#!/usr/bin/env node
/**
 * Keeps `.local` (gitignored working files) bounded. It finds what can be made again and, with --yes, removes it:
 * - in a finished mission (`.local/missions/<name>` and `.local/scratch/<name>`): Python environments, node_modules,
 *   downloads (`dl`), build trees and screen recordings. Briefs, logs, results, sources and models stay.
 * - APKs (and their .sha256) in `.local/out` or loose in `.local` itself, past the newest few of them all.
 * - in `.local/worktrees`: loose logs.
 * A mission counts as finished when its log, brief or results haven't changed for --days days, or when it is named with
 * --mission (whatever its age). It never follows a link, so a mission's scratch on another disk is cleaned through
 * `.local/scratch`, not through links inside it. Without --yes it only lists. It then prints the size of `.local` and
 * warns above the budget.
 *
 * Usage: npm run clean:local [-- --yes] [--mission <name>] [--days 3] [--keep-apks 3] [--budget-gb 20]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Directories that only hold what a tool can make again. */
export const CACHE_DIRS = new Set(["venv", ".venv", "node_modules", "__pycache__", "dl", "build", ".gradle", ".cxx", ".kotlin"]);
/** Screen recordings: they show people's conversations, so they don't outlive the mission. */
export const RECORDINGS = /\.(mp4|webm|mkv)$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Bytes under `p`, not following links. */
export function sizeOf(p) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!st) return 0;
  if (!st.isDirectory()) return st.size;
  let n = 0;
  for (const e of fs.readdirSync(p)) n += sizeOf(path.join(p, e));
  return n;
}

/** When a mission last moved: the newest of its notes, else the folder itself. */
function lastTouched(dir) {
  const times = ["log.md", "brief.md", "results.md"]
    .map((f) => fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.mtimeMs)
    .filter((t) => t !== undefined);
  return times.length ? Math.max(...times) : fs.statSync(dir).mtimeMs;
}

/** The caches and recordings under a mission's folder, without descending into what goes. */
function missionWaste(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && CACHE_DIRS.has(e.name)) out.push({ path: p, why: "cache" });
    else if (e.isDirectory()) missionWaste(p, out);
    else if (e.isFile() && RECORDINGS.test(e.name)) out.push({ path: p, why: "recording" });
  }
}

function dirs(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name));
}

/**
 * What can go under `local` (a `.local` folder), as { path, why }. A mission's age comes from its notes in `missions`;
 * its folder in `scratch`, matched by name, goes with it.
 */
export function plan({ local, now = Date.now(), days = 3, mission, keepApks = 3 }) {
  const out = [];
  const missions = dirs(path.join(local, "missions"));
  const finished = new Set(mission ? [mission] : missions.filter((d) => now - lastTouched(d) >= days * DAY_MS).map((d) => path.basename(d)));
  for (const d of [...missions, ...dirs(path.join(local, "scratch"))]) if (finished.has(path.basename(d))) missionWaste(d, out);

  const apks = [local, path.join(local, "out")]
    .filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".apk")).map((e) => path.join(d, e.name)));
  apks.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const apk of apks.slice(keepApks)) {
    out.push({ path: apk, why: "old APK" });
    if (fs.existsSync(`${apk}.sha256`)) out.push({ path: `${apk}.sha256`, why: "old APK" });
  }

  const trees = path.join(local, "worktrees");
  if (fs.existsSync(trees)) {
    for (const f of fs.readdirSync(trees, { withFileTypes: true })) {
      const p = path.join(trees, f.name);
      if (f.isFile() && f.name.endsWith(".log") && now - fs.statSync(p).mtimeMs >= days * DAY_MS) out.push({ path: p, why: "old log" });
    }
  }
  return out;
}

const gb = (n) => `${(n / 1e9).toFixed(1)} GB`;

function args(argv) {
  const a = { yes: false, days: 3, keepApks: 3, budgetGb: 20, mission: undefined };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--yes") a.yes = true;
    else if (k === "--mission") a.mission = argv[++i];
    else if (k === "--days") a.days = Number(argv[++i]);
    else if (k === "--keep-apks") a.keepApks = Number(argv[++i]);
    else if (k === "--budget-gb") a.budgetGb = Number(argv[++i]);
    else throw new Error(`unknown option ${k}`);
  }
  return a;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = args(process.argv.slice(2));
  // the main checkout's .local, also when run from a worktree inside it
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim();
  const local = path.join(path.dirname(common), ".local");
  const found = plan({ local, days: a.days, mission: a.mission, keepApks: a.keepApks }).map((f) => ({ ...f, bytes: sizeOf(f.path) }));
  for (const f of found) console.log(`${gb(f.bytes).padStart(9)}  ${f.why.padEnd(9)}  ${path.relative(local, f.path)}`);
  const total = found.reduce((n, f) => n + f.bytes, 0);
  if (a.yes) for (const f of found) fs.rmSync(f.path, { recursive: true, force: true });
  console.log(found.length ? `${a.yes ? "Removed" : "Would remove (add --yes)"}: ${gb(total)} in ${found.length} places` : "Nothing to remove.");
  const scratch = path.join(local, "scratch");
  const size = sizeOf(local) + (fs.existsSync(scratch) ? sizeOf(fs.realpathSync(scratch)) : 0);
  console.log(`.local now holds ${gb(size)} (scratch included).`);
  if (size > a.budgetGb * 1e9) {
    console.warn(`Over the ${a.budgetGb} GB budget: move models and exports a mission still needs to .local/scratch, ask the user about the rest.`);
  }
}
