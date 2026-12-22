import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const withRoarNotices = require("../plugins/with-roar-notices.js");
const { copyRoarNotices } = withRoarNotices;

test("copyRoarNotices copies Roar's NOTICE and LICENSES.md byte-for-byte into Android assets", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harns-roar-notices-"));
  const roarDir = path.join(tmp, "roar");
  try {
    fs.mkdirSync(roarDir);
    fs.writeFileSync(path.join(roarDir, "NOTICE"), "Notice ©\n");
    fs.writeFileSync(path.join(roarDir, "LICENSES.md"), "# Licences\r\n");
    copyRoarNotices(tmp, roarDir);
    const noticesDir = path.join(tmp, "app/src/main/assets/notices");
    assert.deepEqual(
      fs.readFileSync(path.join(noticesDir, "roar-NOTICE.txt")),
      fs.readFileSync(path.join(roarDir, "NOTICE")),
    );
    assert.deepEqual(
      fs.readFileSync(path.join(noticesDir, "roar-LICENSES.md")),
      fs.readFileSync(path.join(roarDir, "LICENSES.md")),
    );

    // Overwrites stale notices on subsequent prebuilds
    fs.writeFileSync(path.join(noticesDir, "roar-NOTICE.txt"), "stale");
    copyRoarNotices(tmp, roarDir);
    assert.deepEqual(
      fs.readFileSync(path.join(noticesDir, "roar-NOTICE.txt")),
      fs.readFileSync(path.join(roarDir, "NOTICE")),
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("copyRoarNotices throws when a source notice is missing", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harns-roar-notices-"));
  const emptyRoar = fs.mkdtempSync(path.join(os.tmpdir(), "harns-roar-empty-"));
  try {
    assert.throws(() => copyRoarNotices(tmp, emptyRoar), /with-roar-notices: missing/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(emptyRoar, { recursive: true, force: true });
  }
});

test("withRoarNotices registers an android dangerous mod", () => {
  const cfg = withRoarNotices({ name: "harns", slug: "harns" });
  assert.equal(typeof cfg.mods?.android?.dangerous, "function");
});
