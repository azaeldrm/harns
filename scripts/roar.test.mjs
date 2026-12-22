import assert from "node:assert/strict";
import { test } from "node:test";
import { skipNote, withoutRoar } from "./roar.mjs";

test("steps that need Roar are skipped only in CI, and only when it isn't there", () => {
  assert.equal(withoutRoar({ CI: "true" }, false), true);
  assert.equal(withoutRoar({ CI: "true" }, true), false);
  assert.equal(withoutRoar({}, false), false, "on a computer a missing Roar fails the check");
  assert.match(skipNote("types"), /^::warning .*types did not run/);
});
