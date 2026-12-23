import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import {
  applyVersionBump,
  bufferContainsAny,
  buildPathNeedles,
  buildReleaseEnv,
  bundleHasCommit,
  checkApkAbis,
  checkVersionMatch,
  compareBuildToolsVersion,
  evaluatePreflight,
  findApkAbis,
  findDirtyPaths,
  formatLocalProperties,
  formatReleaseNotes,
  formatShellCommand,
  ghReleaseArgs,
  gradleReleaseArgs,
  parseApksignerOutput,
  parseArgs,
  parseBadging,
  parseKeytoolSha256,
  parseProperties,
  parseVersion,
  resolveAndroidSdkDir,
  selectCodeEntries,
  sortBuildToolsVersions,
  validateKeystoreProperties,
  validateRoarPackage,
  verifyBadging,
  verifySigningInfo,
} from "./release.mjs";

test("parseVersion accepts strict x.y.z and computes Android versionCode", () => {
  assert.deepEqual(parseVersion("0.1.0"), { version: "0.1.0", major: 0, minor: 1, patch: 0, versionCode: 100 });
  assert.deepEqual(parseVersion("0.1.5"), { version: "0.1.5", major: 0, minor: 1, patch: 5, versionCode: 105 });
  assert.deepEqual(parseVersion("1.2.3"), { version: "1.2.3", major: 1, minor: 2, patch: 3, versionCode: 10203 });
  assert.deepEqual(parseVersion("2.99.99"), { version: "2.99.99", major: 2, minor: 99, patch: 99, versionCode: 29999 });
});

test("parseVersion rejects malformed, prefixed, zero, or out-of-range versions", () => {
  for (const bad of ["v0.1.0", "0.1", "1.2.3.4", "01.2.3", "1.2.3-rc1", "0.0.0", "1.100.0", "1.0.100", ""]) {
    assert.throws(() => parseVersion(bad), `expected ${JSON.stringify(bad)} to be rejected`);
  }
});

test("parseArgs handles release, --dry-run, --no-hexagon, --bump, --help and rejects invalid combinations", () => {
  assert.deepEqual(parseArgs(["0.2.0"]), { help: false, bump: false, dryRun: false, noHexagon: false, version: "0.2.0", major: 0, minor: 2, patch: 0, versionCode: 200 });
  assert.deepEqual(parseArgs(["0.2.0", "--dry-run"]), { help: false, bump: false, dryRun: true, noHexagon: false, version: "0.2.0", major: 0, minor: 2, patch: 0, versionCode: 200 });
  assert.deepEqual(parseArgs(["0.2.0", "--no-hexagon"]), { help: false, bump: false, dryRun: false, noHexagon: true, version: "0.2.0", major: 0, minor: 2, patch: 0, versionCode: 200 });
  assert.deepEqual(parseArgs(["0.2.0", "--dry-run", "--no-hexagon"]), { help: false, bump: false, dryRun: true, noHexagon: true, version: "0.2.0", major: 0, minor: 2, patch: 0, versionCode: 200 });
  assert.deepEqual(parseArgs(["0.2.0", "--bump"]), { help: false, bump: true, dryRun: false, noHexagon: false, version: "0.2.0", major: 0, minor: 2, patch: 0, versionCode: 200 });
  assert.equal(parseArgs(["--help"]).help, true);
  assert.throws(() => parseArgs([]), /missing version/);
  assert.throws(() => parseArgs(["0.2.0", "--bump", "--dry-run"]), /cannot be combined/);
  assert.throws(() => parseArgs(["0.2.0", "--bump", "--no-hexagon"]), /cannot be combined/);
  assert.throws(() => parseArgs(["0.2.0", "--nope"]), /unknown option/);
  assert.throws(() => parseArgs(["0.2.0", "0.3.0"]), /unexpected argument/);
});

test("applyVersionBump and checkVersionMatch keep app.json, app/package.json and package-lock.json in sync", () => {
  const before = {
    appJson: { expo: { name: "harns", version: "0.1.0", android: { package: "dev.azaeldrm.harns", predictiveBackGestureEnabled: false } } },
    appPkg: { name: "harns-app", version: "0.1.0" },
    lockJson: { name: "harns", packages: { "": { version: "0.1.0" }, app: { name: "harns-app", version: "0.1.0" } } },
  };
  const after = applyVersionBump(before, { version: "0.2.1", versionCode: 201 });
  assert.equal(after.appJson.expo.version, "0.2.1");
  assert.equal(after.appJson.expo.android.versionCode, 201);
  assert.deepEqual(Object.keys(after.appJson.expo.android), ["package", "versionCode", "predictiveBackGestureEnabled"]);
  assert.equal(after.appPkg.version, "0.2.1");
  assert.equal(after.lockJson.packages.app.version, "0.2.1");
  assert.deepEqual(checkVersionMatch(after, { version: "0.2.1", versionCode: 201 }), []);
  assert.equal(checkVersionMatch(before, { version: "0.2.1", versionCode: 201 }).length, 4);
});

test("findDirtyPaths catches modified tracked files, renames and untracked files under app/core/scripts only", () => {
  const porcelain = [
    " M README.md",
    "R  scripts/new.mjs", "scripts/old.mjs",
    "?? app/leak.ts",
    "?? core/extra.js",
    "?? scripts/tmp.mjs",
    "?? scratch-note.txt",
    "?? docs/draft.md",
    "!! app/android/build",
    "",
  ].join("\0");
  assert.deepEqual(findDirtyPaths(porcelain), {
    tracked: ["README.md", "scripts/new.mjs"],
    untracked: ["app/leak.ts", "core/extra.js", "scripts/tmp.mjs"],
  });
  assert.deepEqual(findDirtyPaths(""), { tracked: [], untracked: [] });
});

test("parseProperties and validateKeystoreProperties handle comments, escapes and never leak passwords", () => {
  const parsed = parseProperties("# comment\n! alt\nstoreFile = release.keystore\nstorePassword=p=w\\:1\nkeyAlias: harns\nkeyPassword=secret\n");
  assert.deepEqual(parsed, { storeFile: "release.keystore", storePassword: "p=w:1", keyAlias: "harns", keyPassword: "secret" });

  const ok = validateKeystoreProperties(parsed, "/repo/app/android-keys", (p) => p === path.resolve("/repo/app/android-keys", "release.keystore"));
  assert.equal(ok.ok, true);

  const missingFile = validateKeystoreProperties(parsed, "/repo/app/android-keys", () => false);
  assert.equal(missingFile.ok, false);
  assert.doesNotMatch(missingFile.error, /secret|p=w/);

  const missingField = validateKeystoreProperties({ storeFile: "a.jks" }, "/repo/app/android-keys", () => true);
  assert.equal(missingField.ok, false);
  assert.match(missingField.error, /storePassword/);
});

test("validateRoarPackage requires installed roar with dist/index.js and android-core/prebuilt/", () => {
  const pkgPath = path.join("/srv/work/harns", "node_modules", "roar", "package.json");
  const distPath = path.join("/srv/work/harns", "node_modules", "roar", "dist", "index.js");
  const prebuiltPath = path.join("/srv/work/harns", "node_modules", "roar", "android-core", "prebuilt");

  const ok = validateRoarPackage("/srv/work/harns", {
    exists: (p) => [pkgPath, distPath, prebuiltPath].includes(p),
    readFile: () => JSON.stringify({ name: "roar", version: "0.1.0" }),
  });
  assert.deepEqual(ok, { ok: true, version: "0.1.0" });

  const missingPkg = validateRoarPackage("/srv/work/harns", { exists: () => false });
  assert.equal(missingPkg.ok, false);
  assert.match(missingPkg.error, /missing/);

  const wrongPkg = validateRoarPackage("/srv/work/harns", {
    exists: () => true,
    readFile: () => JSON.stringify({ name: "other" }),
  });
  assert.equal(wrongPkg.ok, false);
  assert.match(wrongPkg.error, /not the roar package/);

  const missingDist = validateRoarPackage("/srv/work/harns", {
    exists: (p) => p === pkgPath || p === prebuiltPath,
    readFile: () => JSON.stringify({ name: "roar", version: "0.1.0" }),
  });
  assert.equal(missingDist.ok, false);
  assert.match(missingDist.error, /no built dist/);

  const missingPrebuilt = validateRoarPackage("/srv/work/harns", {
    exists: (p) => p === pkgPath || p === distPath,
    readFile: () => JSON.stringify({ name: "roar", version: "0.1.0" }),
  });
  assert.equal(missingPrebuilt.ok, false);
  assert.match(missingPrebuilt.error, /android-core\/prebuilt/);
});

test("evaluatePreflight turns tag/HEAD/gh failures into warnings in --dry-run while keeping hard checks fatal", () => {
  const base = {
    version: "0.2.0",
    tag: "v0.2.0",
    versionMismatches: ["app/app.json expo.version is \"0.1.0\", expected \"0.2.0\""],
    dirty: { tracked: ["README.md"], untracked: ["app/new.ts"] },
    keystoreError: "app/android-keys/keystore.properties is missing",
    roarError: "node_modules/roar has no android-core/prebuilt/",
    fetchError: "git fetch origin failed: offline",
    headMismatch: "HEAD (aaaaaaa) is not at origin/main (bbbbbbb)",
    localTagExists: true,
    remoteTagExists: true,
    remoteTagError: null,
    ghAuthError: "gh auth status failed",
    ghReleaseExists: true,
    ghReleaseError: null,
  };

  const real = evaluatePreflight(base, { dryRun: false });
  assert.equal(real.warnings.length, 0);
  assert.equal(real.errors.length, 11);

  const dry = evaluatePreflight(base, { dryRun: true });
  assert.equal(dry.errors.length, 5);
  assert.equal(dry.warnings.length, 6);
});

test("resolveAndroidSdkDir checks ANDROID_HOME, ANDROID_SDK_ROOT, then ~/Android/Sdk", () => {
  assert.equal(
    resolveAndroidSdkDir({ env: { ANDROID_HOME: "/sdk1", ANDROID_SDK_ROOT: "/sdk2" }, homeDir: "/home/amber", exists: (p) => p === "/sdk1" }),
    "/sdk1",
  );
  assert.equal(
    resolveAndroidSdkDir({ env: { ANDROID_HOME: "/missing", ANDROID_SDK_ROOT: "/sdk2" }, homeDir: "/home/amber", exists: (p) => p === "/sdk2" }),
    "/sdk2",
  );
  assert.equal(
    resolveAndroidSdkDir({ env: {}, homeDir: "/home/amber", exists: (p) => p === path.join("/home/amber", "Android", "Sdk") }),
    path.join("/home/amber", "Android", "Sdk"),
  );
  assert.throws(() => resolveAndroidSdkDir({ env: {}, homeDir: "/home/amber", exists: () => false }), /Android SDK not found/);
});

test("formatLocalProperties, buildReleaseEnv and gradleReleaseArgs produce exact build inputs", () => {
  assert.equal(formatLocalProperties("/home/amber/Android/Sdk"), "sdk.dir=/home/amber/Android/Sdk\n");
  assert.equal(formatLocalProperties("C:\\Android\\Sdk"), "sdk.dir=C\\:\\\\Android\\\\Sdk\n");

  const env = buildReleaseEnv(
    { PATH: "/usr/bin", EXPO_PUBLIC_HARNS_DEV: "1", EXPO_PUBLIC_HARNS_DEV_EXTRA: "yes", KEEP: "ok" },
    { shortSha: "abc1234", sdkDir: "/sdk" },
  );
  assert.equal(env.EXPO_PUBLIC_COMMIT, "abc1234");
  assert.equal(env.ANDROID_HOME, "/sdk");
  assert.equal(env.ANDROID_SDK_ROOT, "/sdk");
  assert.equal(env.KEEP, "ok");
  assert.equal("EXPO_PUBLIC_HARNS_DEV" in env, false);
  assert.equal("EXPO_PUBLIC_HARNS_DEV_EXTRA" in env, false);

  const args = gradleReleaseArgs("/repo/scripts/release.init.gradle");
  assert.deepEqual(args.slice(0, 2), ["--init-script", "/repo/scripts/release.init.gradle"]);
  const bundleIdx = args.indexOf(":app:createBundleReleaseJsAndAssets");
  assert.ok(bundleIdx >= 0);
  assert.equal(args[bundleIdx + 1], "--rerun");
  assert.ok(args.includes(":app:assembleRelease"));
  assert.ok(args.includes("-PreactNativeArchitectures=arm64-v8a"));
  assert.equal(args.includes("-ProarHexagon=false"), false);

  const noHexArgs = gradleReleaseArgs("/repo/scripts/release.init.gradle", { noHexagon: true });
  assert.ok(noHexArgs.includes("-ProarHexagon=false"));
});

test("buildPathNeedles includes home and repo path; selectCodeEntries includes assets/dsp/*.so", () => {
  const needles = buildPathNeedles({
    homeDir: "/home/amber",
    repoRoot: "/srv/work/harns",
  });
  assert.deepEqual(needles, ["/home/amber", path.resolve("/srv/work/harns")]);
  assert.equal(bufferContainsAny(Buffer.from("clean binary bytes"), needles), false);
  assert.equal(bufferContainsAny(Buffer.from("elf\0/srv/work/harns/app/modules/harns-ssh/x.c\0"), needles), true);
  assert.equal(bufferContainsAny(Buffer.from("/home/amber", "utf16le"), needles), true);

  const selected = selectCodeEntries([
    "classes.dex",
    "assets/index.android.bundle",
    "assets/dsp/libggml-htp-v75.so",
    "assets/dsp/libggml-htp-v75.so.sha256",
    "assets/notices/roar-NOTICE.txt",
    "lib/arm64-v8a/libroar.so",
    "lib/arm64-v8a/libroar_hexagon.so",
  ]);
  assert.deepEqual(selected, [
    "classes.dex",
    "assets/index.android.bundle",
    "assets/dsp/libggml-htp-v75.so",
    "lib/arm64-v8a/libroar.so",
    "lib/arm64-v8a/libroar_hexagon.so",
  ]);
});

test("checkApkAbis accepts arm64-v8a only and rejects missing or extra ABIs", () => {
  assert.deepEqual(findApkAbis(["classes.dex", "lib/arm64-v8a/libfoo.so", "lib/arm64-v8a/libbar.so"]), ["arm64-v8a"]);
  assert.equal(checkApkAbis(["lib/arm64-v8a/libfoo.so"]).ok, true);
  assert.equal(checkApkAbis(["classes.dex"]).ok, false);
  assert.equal(checkApkAbis(["lib/arm64-v8a/libfoo.so", "lib/x86_64/libfoo.so"]).ok, false);
});

test("build-tools version sorting picks the newest release", () => {
  assert.deepEqual(
    sortBuildToolsVersions(["35.0.0", "37.0.0-rc1", "37.0.0", "9.0.0", "36.1.0", "36.0.0", ".DS_Store"]),
    ["37.0.0", "37.0.0-rc1", "36.1.0", "36.0.0", "35.0.0", "9.0.0"],
  );
  assert.ok(compareBuildToolsVersion("37.0.0", "36.0.0") < 0);
});

test("signing verification matches release keystore and rejects debug certs or mismatches", () => {
  const sha = "d3689f7712c7d22091df37e22f30ddbbfd16787d3207f8034f84f06bb3a94fcd";
  const keytoolOut = [
    "Alias name: harns",
    "Certificate[1]:",
    "Certificate fingerprints:",
    "\t SHA1: E9:A3:AF",
    "\t SHA256: D3:68:9F:77:12:C7:D2:20:91:DF:37:E2:2F:30:DD:BB:FD:16:78:7D:32:07:F8:03:4F:84:F0:6B:B3:A9:4F:CD",
  ].join("\n");
  assert.equal(parseKeytoolSha256(keytoolOut), sha);

  const v3Out = [
    "V3.0 Signer: certificate DN: CN=harns release",
    `V3.0 Signer: certificate SHA-256 digest: ${sha}`,
  ].join("\n");
  assert.equal(verifySigningInfo(parseApksignerOutput(v3Out), sha).ok, true);

  const legacyOut = [
    "Signer #1 certificate DN: CN=harns release",
    `Signer #1 certificate SHA-256 digest: ${sha}`,
  ].join("\n");
  assert.equal(verifySigningInfo(parseApksignerOutput(legacyOut), sha).ok, true);

  const debugOut = [
    "V3.0 Signer: certificate DN: CN=Android Debug, O=Android, C=US",
    `V3.0 Signer: certificate SHA-256 digest: ${sha}`,
  ].join("\n");
  const debugRes = verifySigningInfo(parseApksignerOutput(debugOut), sha);
  assert.equal(debugRes.ok, false);
  assert.match(debugRes.error, /debug certificate/i);

  const wrongRes = verifySigningInfo(parseApksignerOutput(v3Out), "0".repeat(64));
  assert.equal(wrongRes.ok, false);
  assert.match(wrongRes.error, /does not match keystore/);
});

test("parseBadging and verifyBadging validate package, versionName and versionCode", () => {
  const out = "package: name='dev.azaeldrm.harns' versionCode='200' versionName='0.2.0' platformBuildVersionName='16'\nsdkVersion:'31'\n";
  const parsed = parseBadging(out);
  assert.deepEqual(parsed, { packageName: "dev.azaeldrm.harns", versionCode: 200, versionName: "0.2.0" });
  assert.equal(verifyBadging(parsed, { packageName: "dev.azaeldrm.harns", version: "0.2.0", versionCode: 200 }).ok, true);
  assert.equal(verifyBadging(parsed, { packageName: "dev.azaeldrm.harns", version: "0.2.0", versionCode: 201 }).ok, false);
});

test("bundleHasCommit, formatReleaseNotes, ghReleaseArgs and formatShellCommand", () => {
  assert.equal(bundleHasCommit(Buffer.from("...harns 0.2.0 (abc1234)..."), "abc1234"), true);
  assert.equal(bundleHasCommit(Buffer.from("...harns 0.2.0..."), "abc1234"), false);

  const notes = formatReleaseNotes({
    version: "0.2.0",
    versionCode: 200,
    apkName: "harns-0.2.0-arm64.apk",
    sizeBytes: 94_371_840,
    sha256: "a".repeat(64),
    shortSha: "abc1234",
    fullSha: "abc1234".padEnd(40, "0"),
  });
  assert.match(notes, /Android 12\+, arm64-v8a/);
  assert.match(notes, /harns-0\.2\.0-arm64\.apk/);
  assert.match(notes, /a{64}/);
  assert.match(notes, /abc1234/);

  const args = ghReleaseArgs({
    tag: "v0.2.0",
    apkPath: "/repo/.local/out/harns-0.2.0-arm64.apk",
    fullSha: "f".repeat(40),
    version: "0.2.0",
    notesPath: "/repo/.local/out/harns-0.2.0-notes.md",
  });
  assert.deepEqual(args, [
    "release",
    "create",
    "v0.2.0",
    "/repo/.local/out/harns-0.2.0-arm64.apk",
    "--target",
    "f".repeat(40),
    "--title",
    "harns 0.2.0",
    "--notes-file",
    "/repo/.local/out/harns-0.2.0-notes.md",
  ]);
  assert.equal(args.includes("--generate-notes"), false);
  assert.match(formatShellCommand("gh", args), /--title 'harns 0\.2\.0'/);
});
