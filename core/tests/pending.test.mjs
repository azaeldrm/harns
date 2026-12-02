import { test } from "node:test";
import assert from "node:assert/strict";
import { PENDING_MS, lastUserMessage, startPending, withPending } from "../model/chat/pending.js";

const user = (text) => ({ kind: "message", role: "user", text });
const reply = (text) => ({ kind: "message", role: "assistant", text });

test("a sent message shows at once at the end, marked pending with its state", () => {
  const log = [user("first"), reply("ok")];
  const p = startPending(log, "second", { state: "sent" }, 1000);
  const { rows, done } = withPending(log, p, 2000);
  assert.equal(done, false);
  assert.deepEqual(rows.at(-1), { kind: "message", role: "user", phase: "", text: "second", pending: true, state: "sent" });
  assert.equal(rows.length, 3);
});

test("it goes once the log has a newer message of the person's (the real one)", () => {
  const log = [user("first"), reply("ok")];
  const p = startPending(log, "second", {}, 1000);
  const later = [...log, user("second")];
  assert.deepEqual(withPending(later, p, 2000), { rows: later, done: true });
});

test("a read that only adds the agent's reply keeps it", () => {
  const log = [user("first")];
  const p = startPending(log, "second", {}, 1000);
  assert.equal(withPending([...log, reply("still working")], p, 2000).done, false);
});

test("it goes after the time allowed, and a caller may allow longer", () => {
  const p = startPending([], "hi", {}, 0);
  assert.equal(withPending([], p, PENDING_MS + 1).done, true);
  assert.equal(withPending([], p, PENDING_MS + 1, 120_000).done, false);
});

test("images ride along; no record leaves the messages as they are", () => {
  const p = startPending([], "look", { images: ["/tmp/a.png"] }, 0);
  assert.deepEqual(withPending([], p, 1).rows[0].images, ["/tmp/a.png"]);
  const log = [user("x")];
  assert.equal(withPending(log, null).rows, log);
  assert.equal(lastUserMessage([user("a"), reply("b")]).text, "a");
});
