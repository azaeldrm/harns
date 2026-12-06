// The comment lint finds what it should, and leaves docstrings and look-alikes alone.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("lint-comments.mjs", import.meta.url));
const passes = (name, code) => {
  const dir = mkdtempSync(join(tmpdir(), "comments-"));
  try { writeFileSync(join(dir, name), code); return spawnSync(process.execPath, [script, dir]).status === 0; }
  finally { rmSync(dir, { recursive: true, force: true }); }
};

test("comments fail in JavaScript and Python", () => {
  for (const code of ["// why\n", "/* why */\n", "const a = `${1}`; // why\n"]) assert.equal(passes("a.js", code), false, code);
  assert.equal(passes("a.py", "a = 1  # why\n"), false);
});

test("docstrings, markers and look-alikes pass", () => {
  assert.equal(passes("a.mjs", '#!/usr/bin/env node\n/** Why. */\nexport const a = ["https://x", `//${"//"}`, /\\/\\/[/*]/];\n'), true);
  assert.equal(passes("a.py", '#!/usr/bin/env python3\n"""Why."""\na = "# no"\n# harns: a marker\n'), true);
});
