// The parts of scripts/phone-toolset.mjs that need no download: renaming, patching in place, and the checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { linksFor, matches, parseIndex, patchElf, plainName, readAr, readElf, replaceString } from "./phone-toolset.mjs";

/** The smallest ELF file with a string table naming `needed` and `runpath`, and `rest` after it. */
function elf(needed, runpath, rest = "") {
  const strings = Buffer.from(`\0${needed}\0${runpath}\0`), dynamic = Buffer.alloc(16);
  dynamic.writeBigUInt64LE(1n, 0);
  dynamic.writeBigUInt64LE(1n, 8);
  const at = { strings: 64, dynamic: 64 + strings.length }, sections = at.dynamic + 16;
  const head = Buffer.alloc(64), table = Buffer.alloc(128);
  head.writeUInt32BE(0x7f454c46, 0); head[4] = 2; head[5] = 1;
  head.writeBigUInt64LE(BigInt(sections), 40); head.writeUInt16LE(64, 58); head.writeUInt16LE(2, 60);
  const section = (i, type, offset, size, link) => {
    table.writeUInt32LE(type, i * 64 + 4); table.writeBigUInt64LE(BigInt(offset), i * 64 + 24);
    table.writeBigUInt64LE(BigInt(size), i * 64 + 32); table.writeUInt32LE(link, i * 64 + 40);
  };
  section(0, 3, at.strings, strings.length, 0);
  section(1, 6, at.dynamic, 16, 0);
  return Buffer.concat([head, strings, dynamic, table, Buffer.from(rest)]);
}

test("every library gets a name Android unpacks, as long as the old one", () => {
  assert.deepEqual(["libz.so.1", "libicudata.so.79", "libc++_shared.so", "libbz2.so.1.0"].map(plainName), ["libz_1.so", "libicudata_79.so", "libc++_termux.so", "libbz2_1_0.so"]);
  assert.equal(plainName("py__ssl.cpython-314.so"), "libpy__ssl.cpython-314.so");
});

test("a program looks for its libraries beside it, and runs the system's shell", () => {
  const usr = "/data/data/com.termux/files/usr";
  const buf = elf("libz.so.1", `${usr}/lib:${usr}/lib`, `${usr}/bin/sh\0file = '${usr}/bin/sh';`);
  const size = buf.length;
  assert.deepEqual(patchElf(buf, ["libz.so.1", "libz.so"]), ["libz.so.1"]);
  assert.equal(buf.length, size);
  assert.deepEqual(readElf(buf).needed, ["libz_1.so"]);
  assert.match(readElf(buf).strings.toString("latin1"), /\0\$ORIGIN\0/);
  assert.ok(!buf.includes("com.termux"));
  assert.match(buf.toString("latin1"), /file = '\/system\/bin\/sh' +;/);
});

test("a replacement that doesn't fit is refused", () => assert.throws(() => replaceString(Buffer.from("ab\0"), "ab", "abc"), /doesn't fit/));

test("a changed download is refused", () => {
  assert.ok(matches(Buffer.from("x"), "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"));
  assert.ok(!matches(Buffer.from("y"), "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"));
});

test("a .deb's members and Termux's index are read", () => {
  const member = (name, body) => `${name.padEnd(16)}${"0".padEnd(32)}${String(body.length).padEnd(10)}\`\n${body}${body.length % 2 ? "\n" : ""}`;
  const ar = readAr(Buffer.from(`!<arch>\n${member("debian-binary", "2.0")}${member("data.tar.xz", "data")}`));
  assert.equal(ar["data.tar.xz"].toString(), "data");
  assert.equal(parseIndex("Package: bash\nVersion: 5.3\nFilename: pool/bash.deb\n\nPackage: git\nVersion: 2\n").bash.Filename, "pool/bash.deb");
});

test("every download is pinned over https, and every link leads to a lib*.so", () => {
  const pins = JSON.parse(readFileSync(new URL("../app/modules/harns-phone/toolset.json", import.meta.url), "utf8"));
  for (const p of [pins.hc, pins.pi, pins.npm, ...pins.piNeeds, ...pins.termux]) {
    assert.match(p.url, /^https:\/\//);
    assert.match(p.sum, /^([0-9a-f]{64}|sha512-\S{88})$/);
  }
  for (const line of linksFor(["_ssl.so"])) assert.match(line, /^usr\/\S+ lib\S+\.so$/);
});
