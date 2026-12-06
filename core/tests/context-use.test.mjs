import { test } from "node:test";
import assert from "node:assert/strict";
import { contextText, freshContext, healthFill } from "../model/context-use.js";

test("only live terminals' snapshots count, and not one older than its terminal (a reused address)", () => {
  const values = { t1: { percent: 40, updatedAt: 200 }, t2: { percent: 90, updatedAt: 100 }, t3: { percent: 5, updatedAt: 300 } };
  const terminals = [
    { address: "box/t1", state: "live", created_ms: 150_000 },
    { address: "box/t2", state: "live", created_ms: 150_000 },
    { address: "box/t3", state: "exited", created_ms: 0 },
  ];
  assert.deepEqual(Object.keys(freshContext(values, terminals, "box")), ["box/t1"], "t2 started after its snapshot, a previous program's; t3 isn't live");
  assert.deepEqual(Object.keys(freshContext({ t1: values.t1 }, [{ address: "t1", created_ms: 0 }])), ["t1"],
    "this computer (and the phone, per machine): addresses without a host");
});

test("the context in words and as the health bar", () => {
  assert.equal(contextText(38.4), "38% used");
  assert.equal(contextText(38.4, true), "62% left");
  assert.equal(healthFill({}, 30, false), null);
  assert.equal(healthFill({ idle: "#000", working: "#fff" }, 30).share, 70);
});
