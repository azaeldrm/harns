#!/usr/bin/env node
/**
 * Builds, verifies and publishes harns's signed arm64 Android release APK, or bumps the app's versions first.
 *
 * Usage:
 *   npm run release -- <x.y.z> --bump                     # update app/app.json, app/package.json and package-lock.json
 *   npm run release -- <x.y.z> --dry-run [--no-hexagon]   # build, verify, stage into .local/out/ and print gh command
 *   npm run release -- <x.y.z> [--no-hexagon]             # build, verify, stage into .local/out/ and publish release
 */
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WATCHED_UNTRACKED_DIRS = ["app", "core", "scripts"];
const REQUIRED_KEYSTORE_KEYS = ["storeFile", "storePassword", "keyAlias", "keyPassword"];
const REQUIRED_HEXAGON_TOOLS = ["clang", "ld.lld", "llvm-mc"];
const MAX_VERSION_CODE = 2_100_000_000;

/** Parses strict x.y.z and computes Android's monotonic versionCode = major*10000 + minor*100 + patch. */
export function parseVersion(raw) {
  if (typeof raw !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(raw)) {
    throw new Error(`invalid version ${JSON.stringify(raw)}: expected x.y.z (for example 0.2.0, without a v prefix)`);
  }
  const [major, minor, patch] = raw.split(".").map(Number);
  if (minor >= 100 || patch >= 100) {
    throw new Error(`invalid version ${raw}: minor and patch must be below 100 so versionCode stays monotonic`);
  }
  const versionCode = major * 10000 + minor * 100 + patch;
  if (versionCode < 1 || versionCode > MAX_VERSION_CODE) {
    throw new Error(`invalid version ${raw}: computed versionCode ${versionCode} is outside Android's allowed range`);
  }
  return { version: raw, major, minor, patch, versionCode };
}

/** Parses CLI arguments for scripts/release.mjs. */
export function parseArgs(argv) {
  let versionRaw = null;
  let bump = false;
  let dryRun = false;
  let noHexagon = false;
  let help = false;
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--bump") bump = true;
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--no-hexagon") noHexagon = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`);
    else if (versionRaw === null) versionRaw = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (help) return { help: true, bump: false, dryRun: false, noHexagon: false, version: null, versionCode: null };
  if (!versionRaw) throw new Error("missing version: usage: npm run release -- <x.y.z> [--dry-run] [--no-hexagon] | --bump");
  if (bump && dryRun) throw new Error("--bump and --dry-run cannot be combined");
  if (bump && noHexagon) throw new Error("--bump and --no-hexagon cannot be combined");
  const parsed = parseVersion(versionRaw);
  return { help: false, bump, dryRun, noHexagon, ...parsed };
}

/** Returns updated copies of app/app.json, app/package.json and package-lock.json for the given version. */
export function applyVersionBump({ appJson, appPkg, lockJson }, { version, versionCode }) {
  if (!appJson?.expo?.android) throw new Error("app/app.json is missing expo.android");
  if (!lockJson?.packages?.app) throw new Error("package-lock.json is missing packages.app");

  const nextAndroid = {};
  let insertedCode = false;
  for (const [k, v] of Object.entries(appJson.expo.android)) {
    if (k === "versionCode") {
      nextAndroid.versionCode = versionCode;
      insertedCode = true;
    } else {
      nextAndroid[k] = v;
      if (k === "package" && !("versionCode" in appJson.expo.android)) {
        nextAndroid.versionCode = versionCode;
        insertedCode = true;
      }
    }
  }
  if (!insertedCode) nextAndroid.versionCode = versionCode;

  return {
    appJson: { ...appJson, expo: { ...appJson.expo, version, android: nextAndroid } },
    appPkg: { ...appPkg, version },
    lockJson: {
      ...lockJson,
      packages: { ...lockJson.packages, app: { ...lockJson.packages.app, version } },
    },
  };
}

/** Lists every version mismatch across app/app.json, app/package.json and package-lock.json. */
export function checkVersionMatch({ appJson, appPkg, lockJson }, { version, versionCode }) {
  const issues = [];
  if (appJson?.expo?.version !== version) {
    issues.push(`app/app.json expo.version is ${JSON.stringify(appJson?.expo?.version)}, expected ${JSON.stringify(version)}`);
  }
  if (appJson?.expo?.android?.versionCode !== versionCode) {
    issues.push(`app/app.json expo.android.versionCode is ${JSON.stringify(appJson?.expo?.android?.versionCode)}, expected ${versionCode}`);
  }
  if (appPkg?.version !== version) {
    issues.push(`app/package.json version is ${JSON.stringify(appPkg?.version)}, expected ${JSON.stringify(version)}`);
  }
  if (lockJson?.packages?.app?.version !== version) {
    issues.push(`package-lock.json packages.app.version is ${JSON.stringify(lockJson?.packages?.app?.version)}, expected ${JSON.stringify(version)}`);
  }
  return issues;
}

/**
 * Parses `git status --porcelain=v1 -z` output into tracked modifications and untracked paths under watched folders.
 * Skips the second NUL-terminated path emitted for renames and copies.
 */
export function findDirtyPaths(porcelainZ, watchedDirs = WATCHED_UNTRACKED_DIRS) {
  const tracked = [];
  const untracked = [];
  const entries = porcelainZ.split("\0");
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const status = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (status === "!!") continue;
    if (status === "??") {
      if (watchedDirs.some((dir) => filePath === dir || filePath.startsWith(`${dir}/`))) {
        untracked.push(filePath);
      }
      continue;
    }
    tracked.push(filePath);
    if (status[0] === "R" || status[0] === "C" || status[1] === "R" || status[1] === "C") i++;
  }
  return { tracked, untracked };
}

/** Parses a Java .properties file into a key-value map without ever logging values. */
export function parseProperties(text) {
  const out = {};
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const trimmed = line.trimStart();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
    let sep = -1;
    let escaped = false;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === "=" || ch === ":") { sep = i; break; }
    }
    if (sep < 0) continue;
    const unescape = (s) => s.replace(/\\([\\=:!#])/g, "$1");
    const key = unescape(trimmed.slice(0, sep).trim());
    const value = unescape(trimmed.slice(sep + 1).trimStart());
    if (key) out[key] = value;
  }
  return out;
}

/** Validates keystore.properties fields and keystore file presence without including secret values in errors. */
export function validateKeystoreProperties(props, keysDir, exists = fs.existsSync) {
  const missing = REQUIRED_KEYSTORE_KEYS.filter((k) => !props[k]);
  if (missing.length) {
    return { ok: false, error: `app/android-keys/keystore.properties is missing required field(s): ${missing.join(", ")}` };
  }
  const storePath = path.resolve(keysDir, props.storeFile);
  if (!exists(storePath)) {
    return { ok: false, error: `keystore file referenced by app/android-keys/keystore.properties does not exist: ${props.storeFile}` };
  }
  return { ok: true, storePath, keyAlias: props.keyAlias, storePassword: props.storePassword };
}

/** Verifies node_modules/roar resolves to a readable Roar checkout with dist/ built. */
export function validateRoarCheckout(repoRoot, {
  realpath = fs.realpathSync,
  exists = fs.existsSync,
  readFile = (p) => fs.readFileSync(p, "utf8"),
} = {}) {
  const linkPath = path.join(repoRoot, "node_modules", "roar");
  let realPath;
  try {
    realPath = realpath(linkPath);
  } catch {
    return {
      ok: false,
      error: "node_modules/roar is missing or unreadable (clone roar beside harns, run npm ci && npm run build in it, then npm ci here)",
    };
  }
  const pkgPath = path.join(realPath, "package.json");
  if (!exists(pkgPath)) {
    return { ok: false, error: `node_modules/roar (${realPath}) is missing package.json` };
  }
  let pkg;
  try {
    pkg = JSON.parse(readFile(pkgPath));
  } catch {
    return { ok: false, error: `node_modules/roar (${realPath}) has an unreadable package.json` };
  }
  if (pkg?.name !== "roar") {
    return { ok: false, error: `node_modules/roar (${realPath}) is not the roar package (found ${JSON.stringify(pkg?.name)})` };
  }
  if (!exists(path.join(realPath, "dist", "index.js"))) {
    return { ok: false, error: `node_modules/roar (${realPath}) has no built dist/ (run npm run build in roar)` };
  }
  return { ok: true, realPath };
}

/** Reads Roar's commit SHA and whether the linked checkout has uncommitted local changes. */
export function inspectRoarGit(roarRealPath, { runGit = (args) => runQuiet("git", args, { cwd: roarRealPath }) } = {}) {
  const fullRes = runGit(["rev-parse", "HEAD"]);
  if (fullRes.status !== 0) {
    return {
      fullSha: null,
      shortSha: null,
      dirty: false,
      error: `could not read Roar git commit: ${firstLine(fullRes.stderr) || `exit ${fullRes.status}`}`,
    };
  }
  const fullSha = fullRes.stdout.trim();
  const shortRes = runGit(["rev-parse", "--short", "HEAD"]);
  const shortSha = shortRes.status === 0 && shortRes.stdout.trim() ? shortRes.stdout.trim() : fullSha.slice(0, 7);
  const statusRes = runGit(["status", "--porcelain=v1"]);
  const dirty = statusRes.status === 0 && statusRes.stdout.trim().length > 0;
  const statusError = statusRes.status === 0 ? null : `could not check Roar git status: ${firstLine(statusRes.stderr) || `exit ${statusRes.status}`}`;
  return { fullSha, shortSha, dirty, error: statusError };
}

/** Resolves the Hexagon LLVM toolchain root from ROAR_HEXAGON_TOOLCHAIN or <roar>/.local/toolchain/llvm-hmx/build. */
export function resolveHexagonToolchainDir({ env = process.env, roarRealPath, cwd = process.cwd() } = {}) {
  const raw = (env.ROAR_HEXAGON_TOOLCHAIN ?? "").trim();
  if (raw) return path.resolve(cwd, raw);
  return roarRealPath ? path.join(roarRealPath, ".local", "toolchain", "llvm-hmx", "build") : null;
}

function isExecutableFile(filePath) {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Verifies bin/clang, bin/ld.lld and bin/llvm-mc are executable under the Hexagon toolchain directory. */
export function validateHexagonToolchain(toolchainDir, { isExecutable = isExecutableFile } = {}) {
  if (!toolchainDir) {
    return {
      ok: false,
      error: "Hexagon LLVM toolchain path could not be resolved (set ROAR_HEXAGON_TOOLCHAIN, or pass --no-hexagon)",
    };
  }
  const binDir = path.join(toolchainDir, "bin");
  const missing = REQUIRED_HEXAGON_TOOLS.filter((tool) => !isExecutable(path.join(binDir, tool)));
  if (missing.length) {
    return {
      ok: false,
      error: `Hexagon LLVM toolchain not found at ${toolchainDir} (missing executable ${missing.map((t) => `bin/${t}`).join(", ")}). Build it with node_modules/roar/scripts/build-hexagon-toolchain.sh and set ROAR_HEXAGON_TOOLCHAIN, or pass --no-hexagon.`,
    };
  }
  return { ok: true, dir: toolchainDir };
}

/** Classifies preflight check results into blocking errors and (in --dry-run) non-blocking warnings. */
export function evaluatePreflight(checks, { dryRun }) {
  const errors = [];
  const warnings = [];
  const soft = dryRun ? warnings : errors;

  for (const msg of checks.versionMismatches ?? []) {
    errors.push(`${msg} (run npm run release -- ${checks.version} --bump and merge it first)`);
  }
  if (checks.dirty?.tracked?.length) {
    const sample = checks.dirty.tracked.slice(0, 5).join(", ");
    const more = checks.dirty.tracked.length > 5 ? ` (+${checks.dirty.tracked.length - 5} more)` : "";
    errors.push(`working tree has modified tracked files: ${sample}${more}`);
  }
  if (checks.dirty?.untracked?.length) {
    const sample = checks.dirty.untracked.slice(0, 5).join(", ");
    const more = checks.dirty.untracked.length > 5 ? ` (+${checks.dirty.untracked.length - 5} more)` : "";
    errors.push(`untracked files under app, core or scripts: ${sample}${more}`);
  }
  if (checks.keystoreError) errors.push(checks.keystoreError);
  if (checks.roarError) errors.push(checks.roarError);
  if (checks.hexagonToolchainError) errors.push(checks.hexagonToolchainError);
  if (checks.roarWarning) soft.push(checks.roarWarning);

  if (checks.fetchError) soft.push(checks.fetchError);
  if (checks.headMismatch) soft.push(checks.headMismatch);
  if (checks.localTagExists) soft.push(`tag ${checks.tag} already exists locally`);
  if (checks.remoteTagExists) soft.push(`tag ${checks.tag} already exists on origin`);
  if (checks.remoteTagError) soft.push(checks.remoteTagError);
  if (checks.ghAuthError) soft.push(checks.ghAuthError);
  if (checks.ghReleaseExists) soft.push(`GitHub release ${checks.tag} already exists`);
  if (checks.ghReleaseError) soft.push(checks.ghReleaseError);

  return { errors, warnings };
}

/** Resolves the Android SDK directory from ANDROID_HOME, ANDROID_SDK_ROOT, or ~/Android/Sdk. */
export function resolveAndroidSdkDir({ env = process.env, homeDir = os.homedir(), exists = fs.existsSync } = {}) {
  const candidates = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, path.join(homeDir, "Android", "Sdk")].filter(Boolean);
  for (const dir of candidates) {
    if (exists(dir)) return dir;
  }
  throw new Error(`Android SDK not found (checked ANDROID_HOME, ANDROID_SDK_ROOT and ${path.join(homeDir, "Android", "Sdk")})`);
}

/** Formats android/local.properties content for sdk.dir. */
export function formatLocalProperties(sdkDir) {
  return `sdk.dir=${sdkDir.replace(/\\/g, "\\\\").replace(/:/g, "\\:")}\n`;
}

/** Builds a clean release environment: sets EXPO_PUBLIC_COMMIT and strips any EXPO_PUBLIC_HARNS_DEV* variables. */
export function buildReleaseEnv(baseEnv, { shortSha, sdkDir, hexagonToolchainDir } = {}) {
  const env = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (/^EXPO_PUBLIC_HARNS_DEV/.test(k)) continue;
    env[k] = v;
  }
  env.EXPO_PUBLIC_COMMIT = shortSha;
  env.ANDROID_HOME = sdkDir;
  env.ANDROID_SDK_ROOT = sdkDir;
  env.EXPO_NO_TELEMETRY = "1";
  if (hexagonToolchainDir) env.ROAR_HEXAGON_TOOLCHAIN = hexagonToolchainDir;
  return env;
}

/** Gradle arguments for an arm64 release build, rerunning the JS bundle task with the new commit. */
export function gradleReleaseArgs(initScript, { noHexagon = false } = {}) {
  const args = [
    "--init-script",
    initScript,
    ":app:createBundleReleaseJsAndAssets",
    "--rerun",
    ":app:assembleRelease",
    "-PreactNativeArchitectures=arm64-v8a",
  ];
  if (noHexagon) args.push("-ProarHexagon=false");
  return args;
}

/** True if raw bytes contain any of the given strings in UTF-8 or UTF-16LE (never reveals which). */
export function bufferContainsAny(buf, needles) {
  for (const needle of needles) {
    if (!needle) continue;
    if (buf.includes(Buffer.from(needle, "utf8")) || buf.includes(Buffer.from(needle, "utf16le"))) return true;
  }
  return false;
}

/** Local filesystem prefixes that must not appear in release binaries or bundles. */
export function buildPathNeedles({ homeDir = os.homedir(), repoRoot, roarRealPath } = {}) {
  const paths = [
    homeDir,
    repoRoot ? path.resolve(repoRoot) : null,
    roarRealPath ? path.resolve(roarRealPath) : null,
  ].filter(Boolean);
  return [...new Set(paths)];
}

/** APK entries scanned for leaked local build paths (native libs including assets/dsp/*.so, dex and JS bundles). */
export function selectCodeEntries(zipEntries) {
  return zipEntries.filter((e) => /\.(so|dex|bundle)$/.test(e));
}

/** Extracts sorted unique ABI directory names from APK zip entries under lib/. */
export function findApkAbis(zipEntries) {
  const abis = new Set();
  for (const entry of zipEntries) {
    const match = /^lib\/([^/]+)\//.exec(entry);
    if (match) abis.add(match[1]);
  }
  return [...abis].sort();
}

/** Verifies the APK carries native libraries for arm64-v8a only. */
export function checkApkAbis(zipEntries) {
  const abis = findApkAbis(zipEntries);
  if (abis.length === 0) return { ok: false, error: "APK contains no native libraries under lib/" };
  if (abis.length !== 1 || abis[0] !== "arm64-v8a") {
    return { ok: false, error: `APK must contain only lib/arm64-v8a/, found: ${abis.join(", ")}` };
  }
  return { ok: true, abis };
}

/** Compares two Android SDK build-tools version directory names (descending: positive means b is newer than a). */
export function compareBuildToolsVersion(a, b) {
  const parse = (s) => {
    const [core, pre = ""] = s.split("-", 2);
    const nums = core.split(".").map((n) => (/^\d+$/.test(n) ? Number(n) : -1));
    return { nums, pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb.nums[i] ?? 0) - (pa.nums[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!pa.pre && pb.pre) return -1;
  if (pa.pre && !pb.pre) return 1;
  return pb.pre.localeCompare(pa.pre);
}

/** Orders build-tools directory names newest first. */
export function sortBuildToolsVersions(names) {
  return [...names].filter((n) => /^\d/.test(n)).sort(compareBuildToolsVersion);
}

/** Extracts certificate DNs and normalized lowercase SHA-256 digests from `apksigner verify --print-certs`. */
export function parseApksignerOutput(stdout) {
  const dns = [...stdout.matchAll(/\bcertificate DN:\s*(.+)$/gim)].map((m) => m[1].trim());
  const sha256s = [...stdout.matchAll(/\bcertificate SHA-256 digest:\s*([0-9a-fA-F:]+)\s*$/gim)]
    .map((m) => m[1].replaceAll(":", "").toLowerCase());
  return { dns, sha256s };
}

/** Extracts the leaf certificate's normalized lowercase SHA-256 fingerprint from `keytool -list -v`. */
export function parseKeytoolSha256(stdout) {
  const match = /^\s*SHA-?256:\s*([0-9a-fA-F:]+)\s*$/m.exec(stdout);
  return match ? match[1].replaceAll(":", "").toLowerCase() : null;
}

/** Verifies apksigner output is non-debug and every signer matches the keystore's SHA-256 fingerprint. */
export function verifySigningInfo({ dns, sha256s }, expectedSha256) {
  if (!dns.length || !sha256s.length) {
    return { ok: false, error: "apksigner output did not contain any signing certificate" };
  }
  const debugDn = dns.find((dn) => /\bCN\s*=\s*Android Debug\b/i.test(dn));
  if (debugDn) {
    return { ok: false, error: `APK is signed with the Android debug certificate (${debugDn})` };
  }
  const want = expectedSha256?.replaceAll(":", "").toLowerCase();
  if (!want || !/^[0-9a-f]{64}$/.test(want)) {
    return { ok: false, error: "could not read a valid SHA-256 fingerprint from the release keystore" };
  }
  const mismatch = sha256s.find((got) => got !== want);
  if (mismatch) {
    return { ok: false, error: `APK signing certificate (${mismatch}) does not match keystore (${want})` };
  }
  return { ok: true };
}

/** Parses package name, versionCode and versionName from `aapt2 dump badging`. */
export function parseBadging(stdout) {
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith("package:"));
  if (!line) throw new Error("aapt2 dump badging output is missing the package: line");
  const get = (field) => new RegExp(`\\b${field}='([^']*)'`).exec(line)?.[1] ?? null;
  const packageName = get("name");
  const versionCodeRaw = get("versionCode");
  const versionName = get("versionName");
  return {
    packageName,
    versionCode: versionCodeRaw !== null && /^\d+$/.test(versionCodeRaw) ? Number(versionCodeRaw) : null,
    versionName,
  };
}

/** Verifies aapt2 badging fields match the expected package, versionName and versionCode. */
export function verifyBadging(badging, expected) {
  const issues = [];
  if (badging.packageName !== expected.packageName) {
    issues.push(`package is ${JSON.stringify(badging.packageName)}, expected ${JSON.stringify(expected.packageName)}`);
  }
  if (badging.versionName !== expected.version) {
    issues.push(`versionName is ${JSON.stringify(badging.versionName)}, expected ${JSON.stringify(expected.version)}`);
  }
  if (badging.versionCode !== expected.versionCode) {
    issues.push(`versionCode is ${JSON.stringify(badging.versionCode)}, expected ${expected.versionCode}`);
  }
  return issues.length ? { ok: false, error: `APK badging mismatch: ${issues.join("; ")}` } : { ok: true };
}

/** True if the Hermes/JS release bundle contains the expected short commit SHA. */
export function bundleHasCommit(bundleBuf, shortSha) {
  if (!shortSha) return false;
  return bufferContainsAny(bundleBuf, [shortSha]);
}

/** Formats concise user-facing release notes for the GitHub release. */
export function formatReleaseNotes({ version, versionCode, apkName, sizeBytes, sha256, shortSha, fullSha }) {
  const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1);
  return [
    `harns ${version} for Android (**Android 12+, arm64-v8a**).`,
    "",
    `Download \`${apkName}\` and open it on your phone to install (allow installing from your browser or file manager if Android asks).`,
    "",
    `- **APK:** \`${apkName}\` (${sizeMb} MB)`,
    `- **SHA-256:** \`${sha256}\``,
    `- **Commit:** \`${shortSha}\` (${fullSha})`,
    `- **Version code:** ${versionCode}`,
    "",
  ].join("\n");
}

/** Builds the `gh release create` argument list. */
export function ghReleaseArgs({ tag, apkPath, fullSha, version, notesPath }) {
  return [
    "release",
    "create",
    tag,
    apkPath,
    "--target",
    fullSha,
    "--title",
    `harns ${version}`,
    "--notes-file",
    notesPath,
  ];
}

/** Formats a command and arguments with POSIX shell quoting for display in --dry-run. */
export function formatShellCommand(cmd, args) {
  const quote = (s) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
  return [cmd, ...args].map(quote).join(" ");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.allocUnsafe(1 << 20);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function runQuiet(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", ...opts });
}

function runInherit(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) throw new Error(`failed to run ${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with status ${r.status}`);
}

function firstLine(text) {
  return (text ?? "").trim().split(/\r?\n/)[0] ?? "";
}

function findBuildToolsDir(sdkDir) {
  const base = path.join(sdkDir, "build-tools");
  if (!fs.existsSync(base)) throw new Error(`Android SDK build-tools directory not found at ${base}`);
  const ext = process.platform === "win32" ? ".exe" : "";
  const bat = process.platform === "win32" ? ".bat" : "";
  const dirs = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const name of sortBuildToolsVersions(dirs)) {
    const dir = path.join(base, name);
    const apksigner = path.join(dir, `apksigner${bat}`);
    const aapt2 = path.join(dir, `aapt2${ext}`);
    if (fs.existsSync(apksigner) && fs.existsSync(aapt2)) return { dir, apksigner, aapt2 };
  }
  throw new Error(`no Android build-tools version with both apksigner and aapt2 found under ${base}`);
}

function stopGradle(androidDir) {
  const gradlew = path.join(androidDir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
  if (!fs.existsSync(gradlew)) return;
  console.log("\n── stopping Gradle daemon ──");
  spawnSync(gradlew, ["--stop"], { cwd: androidDir, stdio: "inherit", shell: process.platform === "win32" });
}

function collectPreflight({ repoRoot, version, versionCode, tag, noHexagon }) {
  const appJson = readJson(path.join(repoRoot, "app", "app.json"));
  const appPkg = readJson(path.join(repoRoot, "app", "package.json"));
  const lockJson = readJson(path.join(repoRoot, "package-lock.json"));
  const versionMismatches = checkVersionMatch({ appJson, appPkg, lockJson }, { version, versionCode });

  const statusRes = runQuiet("git", ["status", "--porcelain=v1", "-z"], { cwd: repoRoot });
  if (statusRes.status !== 0) throw new Error(`git status failed: ${firstLine(statusRes.stderr)}`);
  const dirty = findDirtyPaths(statusRes.stdout);

  const keysDir = path.join(repoRoot, "app", "android-keys");
  const propsPath = path.join(keysDir, "keystore.properties");
  let keystore = null;
  let keystoreError = null;
  if (!fs.existsSync(propsPath)) {
    keystoreError = "app/android-keys/keystore.properties is missing";
  } else {
    const props = parseProperties(fs.readFileSync(propsPath, "utf8"));
    const check = validateKeystoreProperties(props, keysDir);
    if (!check.ok) keystoreError = check.error;
    else keystore = check;
  }

  const roarCheck = validateRoarCheckout(repoRoot);
  const roarRealPath = roarCheck.ok ? roarCheck.realPath : null;
  const roarError = roarCheck.ok ? null : roarCheck.error;

  let roarGit = null;
  let roarWarning = null;
  if (roarRealPath) {
    roarGit = inspectRoarGit(roarRealPath);
    if (roarGit.dirty) {
      roarWarning = "Roar checkout has uncommitted local changes (a release is built from a commit)";
    } else if (roarGit.error) {
      roarWarning = roarGit.error;
    }
  }

  let hexagonToolchainDir = null;
  let hexagonToolchainError = null;
  if (!noHexagon) {
    const candidate = resolveHexagonToolchainDir({ env: process.env, roarRealPath });
    if (candidate || roarCheck.ok) {
      const check = validateHexagonToolchain(candidate);
      if (check.ok) hexagonToolchainDir = check.dir;
      else hexagonToolchainError = check.error;
    }
  }

  const fetchRes = runQuiet("git", ["fetch", "origin"], { cwd: repoRoot });
  const fetchError = fetchRes.status === 0 ? null : `git fetch origin failed: ${firstLine(fetchRes.stderr) || `exit ${fetchRes.status}`}`;

  const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const shortSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const originMainRes = runQuiet("git", ["rev-parse", "--verify", "origin/main"], { cwd: repoRoot });
  let headMismatch = null;
  if (originMainRes.status !== 0) {
    headMismatch = "origin/main ref is not available locally";
  } else {
    const originMainSha = originMainRes.stdout.trim();
    if (headSha !== originMainSha) {
      headMismatch = `HEAD (${shortSha}) is not at origin/main (${originMainSha.slice(0, shortSha.length)})`;
    }
  }

  const localTagRes = runQuiet("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], { cwd: repoRoot });
  const localTagExists = localTagRes.status === 0;

  const remoteTagRes = runQuiet("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`], { cwd: repoRoot });
  const remoteTagError = remoteTagRes.status === 0 ? null : `could not check tags on origin: ${firstLine(remoteTagRes.stderr) || `exit ${remoteTagRes.status}`}`;
  const remoteTagExists = remoteTagRes.status === 0 && remoteTagRes.stdout.trim().length > 0;

  const ghAuthRes = runQuiet("gh", ["auth", "status"], { cwd: repoRoot });
  const ghAuthError = ghAuthRes.status === 0 ? null : `gh auth status failed (${firstLine(ghAuthRes.stderr) || "not logged in"})`;

  let ghReleaseExists = false;
  let ghReleaseError = null;
  if (!ghAuthError) {
    const ghRelRes = runQuiet("gh", ["release", "view", tag], { cwd: repoRoot });
    if (ghRelRes.status === 0) {
      ghReleaseExists = true;
    } else if (!/release not found/i.test(ghRelRes.stderr ?? "")) {
      ghReleaseError = `could not check GitHub release ${tag}: ${firstLine(ghRelRes.stderr) || `exit ${ghRelRes.status}`}`;
    }
  }

  return {
    appJson,
    headSha,
    shortSha,
    keystore,
    roarRealPath,
    roarGit,
    hexagonToolchainDir,
    checks: {
      version,
      tag,
      versionMismatches,
      dirty,
      keystoreError,
      roarError,
      roarWarning,
      hexagonToolchainError,
      fetchError,
      headMismatch,
      localTagExists,
      remoteTagExists,
      remoteTagError,
      ghAuthError,
      ghReleaseExists,
      ghReleaseError,
    },
  };
}

function verifyBuiltApk({ repoRoot, roarRealPath, apkPath, sdkDir, keystore, packageName, version, versionCode, shortSha, noHexagon }) {
  if (!fs.existsSync(apkPath)) throw new Error(`expected release APK not found at ${apkPath}`);

  console.log("\n── release-check.sh ──");
  const checkArgs = [path.join(repoRoot, "app", "scripts", "release-check.sh")];
  if (noHexagon) checkArgs.push("--no-hexagon");
  checkArgs.push(apkPath);
  runInherit("bash", checkArgs, { cwd: repoRoot });

  console.log("\n── checking ABIs, build paths, signing, badging and commit ──");
  const zipEntries = execFileSync("unzip", ["-Z1", apkPath], { encoding: "utf8", maxBuffer: 16 << 20 })
    .split(/\r?\n/)
    .filter(Boolean);

  const abiCheck = checkApkAbis(zipEntries);
  if (!abiCheck.ok) throw new Error(abiCheck.error);

  // scripts/release.init.gradle keeps them out; a native module that sets its own compiler flags could bring one back
  const buildPaths = buildPathNeedles({ homeDir: os.homedir(), repoRoot, roarRealPath });
  const code = selectCodeEntries(zipEntries);
  const withPaths = code.filter((e) => bufferContainsAny(execFileSync("unzip", ["-p", apkPath, e], { maxBuffer: 256 << 20 }), buildPaths));
  if (withPaths.length) throw new Error(`refusing to ship: this computer's folders are named in ${withPaths.join(", ")}`);
  console.log(`Checked ${code.length} code files: none names this computer's folders.`);

  const tools = findBuildToolsDir(sdkDir);
  const apksignerRes = runQuiet(tools.apksigner, ["verify", "--print-certs", apkPath], { shell: process.platform === "win32" });
  if (apksignerRes.status !== 0) {
    throw new Error(`apksigner verify failed: ${firstLine(apksignerRes.stderr) || firstLine(apksignerRes.stdout)}`);
  }
  const keytoolRes = runQuiet(
    "keytool",
    ["-list", "-v", "-keystore", keystore.storePath, "-alias", keystore.keyAlias, "-storepass:env", "HARNS_KEYSTORE_PASS"],
    { env: { ...process.env, HARNS_KEYSTORE_PASS: keystore.storePassword } },
  );
  if (keytoolRes.status !== 0) {
    throw new Error("keytool failed to inspect the release keystore (check keystore.properties and key alias)");
  }
  const signingCheck = verifySigningInfo(parseApksignerOutput(apksignerRes.stdout), parseKeytoolSha256(keytoolRes.stdout));
  if (!signingCheck.ok) throw new Error(signingCheck.error);
  console.log(`Signature verified with ${path.basename(tools.dir)} apksigner (matches release keystore).`);

  const badgingRes = runQuiet(tools.aapt2, ["dump", "badging", apkPath]);
  if (badgingRes.status !== 0) throw new Error(`aapt2 dump badging failed: ${firstLine(badgingRes.stderr)}`);
  const badgingCheck = verifyBadging(parseBadging(badgingRes.stdout), { packageName, version, versionCode });
  if (!badgingCheck.ok) throw new Error(badgingCheck.error);
  console.log(`Badging verified: ${packageName} ${version} (${versionCode}).`);

  const bundleBuf = execFileSync("unzip", ["-p", apkPath, "assets/index.android.bundle"], { maxBuffer: 128 << 20 });
  if (!bundleHasCommit(bundleBuf, shortSha)) {
    throw new Error(`commit ${shortSha} was not found in assets/index.android.bundle`);
  }
  console.log(`Bundle verified: commit ${shortSha} present.`);
}

function printHelp() {
  console.log([
    "Usage:",
    "  npm run release -- <x.y.z> --bump                     Update app versions and exit",
    "  npm run release -- <x.y.z> --dry-run [--no-hexagon]   Build, verify, stage APK and print gh command",
    "  npm run release -- <x.y.z> [--no-hexagon]             Build, verify, stage APK and publish GitHub release",
  ].join("\n"));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { printHelp(); return; }

  const repoRoot = fileURLToPath(new URL("..", import.meta.url));
  const appDir = path.join(repoRoot, "app");

  if (args.bump) {
    const appJsonPath = path.join(appDir, "app.json");
    const appPkgPath = path.join(appDir, "package.json");
    const lockPath = path.join(repoRoot, "package-lock.json");
    const updated = applyVersionBump(
      { appJson: readJson(appJsonPath), appPkg: readJson(appPkgPath), lockJson: readJson(lockPath) },
      { version: args.version, versionCode: args.versionCode },
    );
    writeJson(appJsonPath, updated.appJson);
    writeJson(appPkgPath, updated.appPkg);
    writeJson(lockPath, updated.lockJson);
    console.log(`Bumped version to ${args.version} (versionCode ${args.versionCode}) in:`);
    console.log("  app/app.json");
    console.log("  app/package.json");
    console.log("  package-lock.json");
    console.log("Commit these changes and merge them into main before running npm run release.");
    return;
  }

  const tag = `v${args.version}`;
  const preflight = collectPreflight({
    repoRoot,
    version: args.version,
    versionCode: args.versionCode,
    tag,
    noHexagon: args.noHexagon,
  });
  if (preflight.roarGit?.shortSha) {
    const suffix = preflight.roarGit.dirty ? " (local changes)" : "";
    console.log(`Roar: ${preflight.roarGit.shortSha} (${preflight.roarGit.fullSha})${suffix}`);
  }
  const { errors, warnings } = evaluatePreflight(preflight.checks, { dryRun: args.dryRun });
  for (const w of warnings) console.warn(`Warning: ${w}`);
  if (errors.length) {
    console.error(`Refusing to release ${args.version}:`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const sdkDir = resolveAndroidSdkDir();
  const env = buildReleaseEnv(process.env, {
    shortSha: preflight.shortSha,
    sdkDir,
    hexagonToolchainDir: preflight.hexagonToolchainDir,
  });
  const androidDir = path.join(appDir, "android");
  const builtApk = path.join(androidDir, "app", "build", "outputs", "apk", "release", "app-release.apk");
  const packageName = preflight.appJson.expo.android.package;

  console.log(`\n── prebuilding app/android for ${args.version} (${preflight.shortSha}) ──`);
  runInherit("npx", ["expo", "prebuild", "-p", "android", "--clean", "--no-install"], {
    cwd: appDir,
    env,
    shell: process.platform === "win32",
  });
  fs.writeFileSync(path.join(androidDir, "local.properties"), formatLocalProperties(sdkDir));

  try {
    stopGradle(androidDir);
    fs.rmSync(builtApk, { force: true });

    console.log(`\n── building arm64 release APK${args.noHexagon ? " (--no-hexagon)" : ""} ──`);
    const gradlew = path.join(androidDir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
    runInherit(
      gradlew,
      gradleReleaseArgs(path.join(repoRoot, "scripts", "release.init.gradle"), { noHexagon: args.noHexagon }),
      { cwd: androidDir, env, shell: process.platform === "win32" },
    );

    verifyBuiltApk({
      repoRoot,
      roarRealPath: preflight.roarRealPath,
      apkPath: builtApk,
      sdkDir,
      keystore: preflight.keystore,
      packageName,
      version: args.version,
      versionCode: args.versionCode,
      shortSha: preflight.shortSha,
      noHexagon: args.noHexagon,
    });

    const commonDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repoRoot, encoding: "utf8" }).trim();
    const outDir = path.join(path.dirname(commonDir), ".local", "out");
    fs.mkdirSync(outDir, { recursive: true });
    const apkName = `harns-${args.version}-arm64.apk`;
    const outApk = path.join(outDir, apkName);
    const outSha = `${outApk}.sha256`;
    const outNotes = path.join(outDir, `harns-${args.version}-notes.md`);

    fs.copyFileSync(builtApk, outApk);
    const sizeBytes = fs.statSync(outApk).size;
    const sha256 = sha256File(outApk);
    fs.writeFileSync(outSha, `${sha256}  ${apkName}\n`);
    fs.writeFileSync(
      outNotes,
      formatReleaseNotes({
        version: args.version,
        versionCode: args.versionCode,
        apkName,
        sizeBytes,
        sha256,
        shortSha: preflight.shortSha,
        fullSha: preflight.headSha,
      }),
    );

    console.log(`\nStaged release APK: ${outApk}`);
    console.log(`Size: ${(sizeBytes / (1024 * 1024)).toFixed(2)} MB (${sizeBytes} bytes)`);
    console.log(`SHA-256: ${sha256}`);
    console.log(`Checksum file: ${outSha}`);
    console.log(`Release notes: ${outNotes}`);

    const ghArgs = ghReleaseArgs({ tag, apkPath: outApk, fullSha: preflight.headSha, version: args.version, notesPath: outNotes });
    if (args.dryRun) {
      console.log("\nDry run complete. Would publish with:");
      console.log(`  ${formatShellCommand("gh", ghArgs)}`);
    } else {
      console.log(`\n── publishing GitHub release ${tag} ──`);
      runInherit("gh", ghArgs, { cwd: repoRoot });
    }
  } finally {
    stopGradle(androidDir);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    main();
  } catch (err) {
    console.error(err?.message ?? String(err));
    process.exit(1);
  }
}
