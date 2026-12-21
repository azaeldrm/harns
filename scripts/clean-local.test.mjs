import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { plan } from "./clean-local.mjs";

const DAY = 24 * 60 * 60 * 1000;

/** A .local with files at the given paths (relative), each `days` old. */
function local(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clean-local-"));
  for (const [rel, days] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "x");
    const t = new Date(Date.now() - days * DAY);
    fs.utimesSync(p, t, t);
  }
  return root;
}
const found = (root, opts = {}) => plan({ local: root, ...opts }).map((f) => [path.relative(root, f.path), f.why]).sort();

test("a finished mission loses its caches and recordings, keeping notes, sources and models", () => {
  const root = local({
    "missions/old/log.md": 10, "missions/old/results.md": 10, "missions/old/p3/venv/bin/python": 10,
    "missions/old/dl/sdk.zip": 10, "missions/old/src/main.c": 10, "missions/old/models/m.gguf": 10,
    "missions/old/raw/screen/run-1.mp4": 10, "missions/old/out/frame.png": 10,
  });
  assert.deepEqual(found(root), [
    ["missions/old/dl", "cache"], ["missions/old/p3/venv", "cache"], ["missions/old/raw/screen/run-1.mp4", "recording"],
  ]);
});

test("a mission touched within --days is left alone unless named", () => {
  const root = local({ "missions/live/log.md": 1, "missions/live/build/a.o": 1 });
  assert.deepEqual(found(root), []);
  assert.deepEqual(found(root, { mission: "live" }), [["missions/live/build", "cache"]]);
});

test("a mission's scratch folder goes by the mission's age", () => {
  const root = local({ "missions/old/log.md": 10, "scratch/old/dl/x": 0, "missions/new/log.md": 0, "scratch/new/dl/x": 0 });
  assert.deepEqual(found(root), [["scratch/old/dl", "cache"]]);
});

test("keeps the newest APKs and old worktree logs only", () => {
  const root = local({ "out/a.apk": 5, "out/a.apk.sha256": 5, "out/b.apk": 4, "out/c.apk": 3, "out/d.apk": 2,
    "worktrees/x.check.log": 10, "worktrees/y.check.log": 0 });
  assert.deepEqual(found(root, { keepApks: 3 }), [["out/a.apk", "old APK"], ["out/a.apk.sha256", "old APK"], ["worktrees/x.check.log", "old log"]]);
});

test("doesn't follow links", () => {
  const root = local({ "missions/old/log.md": 10 });
  const elsewhere = local({ "dl/keep": 0 });
  fs.symlinkSync(elsewhere, path.join(root, "missions/old/link"));
  assert.deepEqual(found(root), []);
});

test("loose APKs in .local count with those in out, newest kept", () => {
  const root = local({ "old.apk": 9, "old.apk.sha256": 9, "out/a.apk": 2, "newest.apk": 1 });
  assert.deepEqual(found(root, { keepApks: 2 }), [["old.apk", "old APK"], ["old.apk.sha256", "old APK"]]);
});
