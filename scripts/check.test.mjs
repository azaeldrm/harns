import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const workflow = read(".github/workflows/check.yml");

test("CI runs the gate people run, `npm run check`, and nothing beside it", () => {
  const runs = [...workflow.matchAll(/^\s*(?:- )?run:\s*(.*)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(runs, ["npm ci", "npm run check"], "add a check to scripts/check.mjs, not to the workflow: otherwise it passes here and fails there");
  assert.equal(JSON.parse(read("package.json")).scripts.check, "node scripts/check.mjs");
});

test("no workflow of this public repository can write to it or read a secret", () => {
  for (const file of readdirSync(new URL(".github/workflows/", root))) {
    const text = read(`.github/workflows/${file}`);
    const permissions = [...text.matchAll(/^ *permissions:(.*(?:\n +.*)*)/gm)].map((m) => m[1].trim());
    assert.deepEqual(permissions, ["contents: read"], `${file}: only a top-level \`contents: read\``);
    assert.doesNotMatch(text, /secrets[.[]|pull_request_target|workflow_run/, `${file}: a pull request from a fork runs its own code here`);
    for (const [, action, ref] of text.matchAll(/uses:\s*([^@\s]+)@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, `${file}: pin ${action} to a commit, since a tag can be moved`);
    assert.match(text, /persist-credentials: false/, `${file}: checkout leaves its token in .git otherwise`);
  }
});
