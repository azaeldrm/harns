#!/usr/bin/env node
/**
 * Builds the Linux tools that "This phone" runs agents with (Node, npm, Pi, bash, git, hc, Python and a few more) from
 * pinned upstream packages, for a build made with -PharnsPhoneMachine=true. The result is ignored by git.
 *
 * Usage:
 *   node scripts/phone-toolset.mjs            # download what's missing, verify, write app/modules/harns-phone/toolset/
 *   node scripts/phone-toolset.mjs --update   # pin Termux's current versions of the same packages, then build
 *
 * Android runs a program only from the app's native library folder, and unpacks only files named lib*.so there. So each
 * program and library is renamed, and what Termux built in for its own app is changed in place (patchElf).
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

net.setDefaultAutoSelectFamilyAttemptTimeout(5000); // Node gives a connection 250 ms by default

const root = fileURLToPath(new URL("..", import.meta.url));
const module = path.join(root, "app/modules/harns-phone");
const PINS = path.join(module, "toolset.json");
const OUT = path.join(module, "toolset");
const TERMUX = "https://packages.termux.dev/apt/termux-main/";
const USR = "data/data/com.termux/files/usr";
const TERMUX_LIB = `/${USR}/lib`;
const TERMUX_SH = `/${USR}/bin/sh`;
const SYSTEM_SH = "/system/bin/sh";
const PYTHON = "lib/python3.14";

/** What runs, by the name its library file gets, and where Termux's packages have it. */
const PROGRAMS = {
  node: "bin/node", bash: "bin/bash", git: "bin/git", gitremotehttp: "libexec/git-core/git-remote-http",
  coreutils: "bin/coreutils", rg: "bin/rg", fd: "bin/fd", grep: "bin/grep", sed: "bin/sed", find: "bin/find",
  xargs: "bin/xargs", python3: "bin/python3.14",
};
/** What Node runs by name, from `usr`. npm is for the agents a person adds, which go in the home folder. */
const SCRIPTS = { npm: "lib/node_modules/npm/bin/npm-cli.js", npx: "lib/node_modules/npm/bin/npx-cli.js" };
/** Loaded by name while running, so no program lists them as needed. */
const PRELOAD = { termuxexec: "lib/libtermux-exec-linker-ld-preload.so" };
const COREUTILS = ("basename cat chmod comm cp cut date df dirname du echo env expr false head id install join ln ls md5sum mkdir "
  + "mktemp mv nl nohup nproc od paste printenv printf pwd readlink realpath rm rmdir seq sha1sum sha256sum shuf sleep sort split "
  + "stat stty tac tail tee test timeout touch tr true truncate tty uname uniq wc whoami yes").split(" ");

/**
 * `libz.so.1` as `libz_1.so`: a name Android unpacks, of the same length, so it fits where the old one stood. The C++
 * library gets a name of its own, since the app has React Native's under the usual one.
 */
export function plainName(soname) {
  if (soname === "libc++_shared.so") return "libc++_termux.so";
  const at = soname.indexOf(".so");
  const plain = `${soname.slice(0, at)}${soname.slice(at + 3).replaceAll(".", "_")}.so`;
  return plain.startsWith("lib") ? plain : `lib${plain}`;
}

const cstring = (s) => Buffer.from(`${s}\0`, "latin1");

/** Overwrites every `from` (a whole C string) in `buf` with the shorter or equal `to`, the rest filled with zeros. */
export function replaceString(buf, from, to) {
  const find = cstring(from);
  if (to.length > from.length) throw new Error(`${to} doesn't fit in place of ${from}`);
  let count = 0;
  for (let at = buf.indexOf(find); at >= 0; at = buf.indexOf(find, at + 1)) {
    buf.fill(0, at, at + find.length);
    buf.write(to, at, "latin1");
    count++;
  }
  return count;
}

/** The names a 64-bit little-endian ELF file needs (DT_NEEDED), and where its dynamic strings are. */
export function readElf(buf) {
  if (buf.readUInt32BE(0) !== 0x7f454c46 || buf[4] !== 2 || buf[5] !== 1) throw new Error("not a 64-bit little-endian ELF file");
  const headers = Number(buf.readBigUInt64LE(40)), size = buf.readUInt16LE(58), count = buf.readUInt16LE(60);
  const section = (i) => {
    const at = headers + i * size;
    return { type: buf.readUInt32LE(at + 4), offset: Number(buf.readBigUInt64LE(at + 24)), size: Number(buf.readBigUInt64LE(at + 32)), link: buf.readUInt32LE(at + 40) };
  };
  const dynamic = Array.from({ length: count }, (_, i) => section(i)).find((s) => s.type === 6);
  if (!dynamic) return { needed: [], strings: buf.subarray(0, 0) };
  const names = section(dynamic.link);
  const strings = buf.subarray(names.offset, names.offset + names.size);
  const needed = [];
  for (let at = dynamic.offset; at < dynamic.offset + dynamic.size; at += 16) {
    if (buf.readBigUInt64LE(at) !== 1n) continue;
    const from = Number(buf.readBigUInt64LE(at + 8));
    needed.push(strings.toString("latin1", from, strings.indexOf(0, from)));
  }
  return { needed, strings };
}

/**
 * Makes one of Termux's files run from the app's library folder: its libraries are looked for beside it and by their
 * plain names, and /system/bin/sh stands in for Termux's own (Node's child_process and git's hooks name it).
 * `versioned` are the packages' library names. Returns the libraries it needs, as it named them.
 */
export function patchElf(buf, versioned) {
  const { needed, strings } = readElf(buf);
  for (let times = 4; times > 0; times--) replaceString(strings, Array(times).fill(TERMUX_LIB).join(":"), "$ORIGIN"); // Python's modules list it twice
  for (const name of versioned) if (name !== plainName(name)) replaceString(strings, name, plainName(name));
  replaceString(buf, TERMUX_SH, SYSTEM_SH);
  const literal = Buffer.from(`'${TERMUX_SH}'`); // in Node's own JavaScript: padded with spaces after the quote
  for (let at = buf.indexOf(literal); at >= 0; at = buf.indexOf(literal, at + 1)) buf.write(`'${SYSTEM_SH}'`.padEnd(literal.length), at, "latin1");
  return needed;
}

/** The members of an `ar` archive, which a .deb is. */
export function readAr(buf) {
  if (buf.toString("latin1", 0, 8) !== "!<arch>\n") throw new Error("not an ar archive");
  const members = {};
  for (let at = 8; at + 60 <= buf.length;) {
    const size = Number(buf.toString("latin1", at + 48, at + 58).trim());
    members[buf.toString("latin1", at, at + 16).trim().replace(/\/$/, "")] = buf.subarray(at + 60, at + 60 + size);
    at += 60 + size + (size % 2);
  }
  return members;
}

/** The files `usr/…` that are links into the library folder: "usr/bin/node libnode.so". */
export function linksFor(pythonModules) {
  const bin = (name, lib) => `usr/bin/${name} lib${lib}.so`;
  return [
    ...Object.keys(PROGRAMS).filter((p) => p !== "gitremotehttp").map((p) => bin(p, p)),
    bin("sh", "bash"), bin("python", "python3"), bin("hc", "hc"), bin("herdr-core", "hc"),
    ...COREUTILS.map((name) => bin(name, "coreutils")),
    "usr/libexec/git-core/git libgit.so",
    ...["git-remote-http", "git-remote-https"].map((name) => `usr/libexec/git-core/${name} libgitremotehttp.so`),
    ...pythonModules.map((file) => `usr/${PYTHON}/lib-dynload/${file} ${plainName(`py_${file}`)}`),
  ];
}

const digest = (algorithm, buf, encoding) => crypto.createHash(algorithm).update(buf).digest(encoding);

/** Whether `buf` is what was pinned: a sha256 in hex, or npm's "sha512-…". */
export const matches = (buf, pin) => (pin.startsWith("sha512-") ? `sha512-${digest("sha512", buf, "base64")}` : digest("sha256", buf, "hex")) === pin;

const cacheDir = () => {
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
  return path.join(path.dirname(common), ".local/cache/phone-toolset");
};

/** A pinned file, downloaded once and checked every time. */
async function fetchPinned(dir, { url, sum }) {
  const file = path.join(dir, `${digest("sha256", sum, "hex").slice(0, 12)}-${path.basename(url)}`);
  if (fs.existsSync(file)) {
    const kept = fs.readFileSync(file);
    if (matches(kept, sum)) return kept;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}. Termux keeps only its newest packages: run with --update to pin those`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!matches(buf, sum)) throw new Error(`${url} isn't the pinned file (checksum mismatch)`);
  fs.writeFileSync(file, buf);
  return buf;
}

/** Every pinned file, a few at a time: Termux's server refuses dozens of connections at once. */
async function fetchAll(dir, pins) {
  const out = [], waiting = [...pins.entries()];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) out[next[0]] = await fetchPinned(dir, next[1]);
  }));
  return out;
}

/** Termux's package index as { name: { Version, Filename, SHA256 } }. */
export function parseIndex(text) {
  return Object.fromEntries(text.split("\n\n").map((block) => Object.fromEntries([...block.matchAll(/^(\w[\w-]*): (.*)$/gm)].map((m) => [m[1], m[2]])))
    .filter((p) => p.Package).map((p) => [p.Package, p]));
}

async function update(pins) {
  const index = parseIndex(await (await fetch(`${TERMUX}dists/stable/main/binary-aarch64/Packages`)).text());
  for (const p of pins.termux) {
    const now = index[p.name];
    if (!now) throw new Error(`Termux has no ${p.name} any more`);
    Object.assign(p, { version: now.Version, url: TERMUX + now.Filename, sum: now.SHA256 });
  }
  fs.writeFileSync(PINS, `${JSON.stringify(pins, null, 2)}\n`);
}

/** The NDK's compiler for arm64 Android 12, from the newest NDK installed. */
function compiler() {
  const sdk = process.env.ANDROID_HOME ?? path.join(os.homedir(), "Android/Sdk"), ndks = path.join(sdk, "ndk");
  const newest = fs.existsSync(ndks) && fs.readdirSync(ndks).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
  if (!newest) throw new Error(`no Android NDK under ${ndks}`);
  const hosts = path.join(ndks, newest, "toolchains/llvm/prebuilt");
  return path.join(hosts, fs.readdirSync(hosts)[0], "bin/aarch64-linux-android31-clang");
}

function untar(buf, dir, ...args) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["-x", "-C", dir, ...args], { input: buf, stdio: ["pipe", "inherit", "inherit"] });
}

/** Copies a file or folder of the packages into the app's files, links followed. */
const copy = (from, to, filter = () => true) => fs.cpSync(from, to, { recursive: true, dereference: true, filter });

/** The same files give the same archive, whoever builds it and when. */
const SAME_EVERY_TIME = ["--format=ustar", "--sort=name", "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner"];

/**
 * Pi's npm package as one `npm install -g` takes without a network (pi/give.mjs): with the packages its bundle still loads
 * by name inside it (jiti for extensions, quickjs-wasi for its code mode, photon for pictures), and only those asked for.
 */
function packPi(from, { pi, piNeeds }, archives, to) {
  const file = path.join(from, "package.json"), info = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [i, { name, version }] of piNeeds.entries()) {
    if (info.dependencies[name] !== version) throw new Error(`Pi ${pi.version} needs ${name} ${info.dependencies[name]}, not ${version}: change piNeeds in toolset.json`);
    untar(archives[i], path.join(from, "node_modules", name), "-z", "--strip-components=1");
  }
  info.dependencies = Object.fromEntries(piNeeds.map(({ name, version }) => [name, version]));
  info.bundleDependencies = Object.keys(info.dependencies);
  fs.writeFileSync(file, JSON.stringify(info, null, 2));
  const leftOut = ["*.map", "package/examples", "package/docs/images", "package/CHANGELOG.md"].map((f) => `--exclude=${f}`);
  const tar = execFileSync("tar", ["-c", ...SAME_EVERY_TIME, ...leftOut, "-C", path.dirname(from), "package"], { maxBuffer: 1 << 28 });
  fs.writeFileSync(to, gzipSync(tar, { level: 9 }));
}

async function build(pins) {
  const cache = cacheDir(), work = fs.mkdtempSync(path.join(os.tmpdir(), "phone-toolset-"));
  fs.mkdirSync(cache, { recursive: true });
  try {
    const [hc, pi, npm, ...rest] = await fetchAll(cache, [pins.hc, pins.pi, pins.npm, ...pins.piNeeds, ...pins.termux]);
    const debs = rest.splice(pins.piNeeds.length);
    for (const deb of debs) untar(readAr(deb)["data.tar.xz"], work, "-J");
    untar(hc, path.join(work, "hc"), "-z");
    untar(pi, path.join(work, "pi"), "-z");
    untar(npm, path.join(work, "npm"), "-z");

    const usr = path.join(work, USR), lib = path.join(usr, "lib"), dynload = path.join(usr, PYTHON, "lib-dynload");
    const libraries = fs.readdirSync(lib).filter((f) => /\.so(\.\d+)*$/.test(f));
    const jni = path.join(OUT, "jniLibs/arm64-v8a"), assets = path.join(OUT, "assets/phone"), files = path.join(work, "files");
    fs.rmSync(OUT, { recursive: true, force: true });
    for (const dir of [jni, assets, files]) fs.mkdirSync(dir, { recursive: true });

    const pythonModules = fs.readdirSync(dynload).filter((f) => f.endsWith(".so") && !/test|xxlimited/.test(f)).sort();
    const queue = [
      ...Object.entries({ ...PROGRAMS, ...PRELOAD }).map(([name, from]) => [path.join(usr, from), `lib${name}.so`]),
      ...pythonModules.map((f) => [path.join(dynload, f), plainName(`py_${f}`)]),
    ];
    const done = new Set();
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [from, name] = next;
      if (done.has(name)) continue;
      done.add(name);
      const buf = fs.readFileSync(from);
      for (const needed of patchElf(buf, libraries)) if (libraries.includes(needed)) queue.push([path.join(lib, needed), plainName(needed)]);
      fs.writeFileSync(path.join(jni, name), buf, { mode: 0o755 });
    }
    fs.copyFileSync(path.join(work, "hc/herdr-core"), path.join(jni, "libhc.so"));
    execFileSync(compiler(), ["-O2", "-Wall", "-Werror", "-s", "-o", path.join(jni, "libjail.so"), "jail.c"], { cwd: path.join(module, "android/src/main/cpp"), stdio: "inherit" });

    const look = path.join(files, "usr/share/harns-pi");
    copy(path.join(module, "pi"), look, (f) => !f.endsWith(".test.mjs"));
    packPi(path.join(work, "pi/package"), pins, rest, path.join(look, "pi.tgz"));
    copy(path.join(usr, "share/git-core/templates"), path.join(files, "usr/share/git-core/templates"));
    copy(path.join(usr, "etc/tls/cert.pem"), path.join(files, "usr/etc/tls/cert.pem"));
    for (const entry of ["x/xterm-256color", "x/xterm", "g/ghostty", "x/xterm-ghostty", "d/dumb", "s/screen-256color", "t/tmux-256color"]) {
      const from = path.join(usr, "share/terminfo", entry);
      if (fs.existsSync(from)) copy(from, path.join(files, "usr/share/terminfo", entry));
    }
    copy(path.join(usr, PYTHON), path.join(files, "usr", PYTHON), (f) => !/\/(lib-dynload|config-3|test|tests|idlelib|tkinter|turtledemo|ensurepip|pydoc_data|__pycache__)/.test(f.slice(usr.length)));
    copy(path.join(work, "npm/package"), path.join(files, "usr/lib/node_modules/npm"), (f) => !/\/npm\/package\/(docs|man|tap-snapshots|test)(\/|$)/.test(f));
    // npm by name, the way its own installer puts it on a computer's PATH
    fs.mkdirSync(path.join(files, "usr/bin"), { recursive: true });
    for (const [name, script] of Object.entries(SCRIPTS)) fs.writeFileSync(path.join(files, "usr/bin", name), `#!/system/bin/sh\nexec node "$PREFIX/${script}" "$@"\n`, { mode: 0o755 });

    fs.writeFileSync(path.join(assets, "links.txt"), `${linksFor(pythonModules).join("\n")}\n`);
    execFileSync("tar", ["-c", ...SAME_EVERY_TIME, "-f", path.join(assets, "files.tar"), "-C", files, "."]);
    fs.writeFileSync(path.join(assets, "version"), digest("sha256", fs.readFileSync(path.join(assets, "files.tar")), "hex").slice(0, 16));
    const size = fs.readdirSync(jni).reduce((n, f) => n + fs.statSync(path.join(jni, f)).size, 0);
    console.log(`${done.size + 2} native files (${(size / 1e6).toFixed(1)} MB) and ${(fs.statSync(path.join(assets, "files.tar")).size / 1e6).toFixed(1)} MB of files in ${path.relative(root, OUT)}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const pins = JSON.parse(fs.readFileSync(PINS, "utf8"));
  if (process.argv.includes("--update")) await update(pins);
  await build(pins);
}
