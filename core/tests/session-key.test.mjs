import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSessionKey, parseSessionKey, sessionKey } from "../model/session-key.js";

test("a session is its machine, address and start, and reads back", () => {
  assert.equal(sessionKey("box", "t7", 1700), "box/t7@1700");
  assert.deepEqual(parseSessionKey("box/t7@1700"), { machine: "box", address: "t7", createdMs: 1700 });
});

test("a local address has no machine part; the desktop's remote address carries its own", () => {
  assert.equal(sessionKey(null, "t7", 5), "t7@5");
  assert.equal(sessionKey(null, "box/t7", 5), "box/t7@5");
  assert.deepEqual(parseSessionKey("t7@5"), { machine: null, address: "t7", createdMs: 5 });
});

test("a reused address is a different session", () => {
  const before = liveSessionKey("box", "t7", { t7: { created_ms: 100 } });
  const after = liveSessionKey("box", "t7", { t7: { created_ms: 200 } });
  assert.notEqual(before, after);
  assert.equal(liveSessionKey("box", "t7", {}), null);
});

test("anything else isn't a session key", () => {
  for (const k of ["box/t7", "t7", "", null, "a/b/c@1"]) assert.equal(parseSessionKey(k), null);
});
