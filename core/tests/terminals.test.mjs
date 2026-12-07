import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyEvent, fromSnapshot, needsYou, tree } from "../model/terminals.js";

const fx = JSON.parse(readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf8"));
const replay = (n = fx.events.length) => fx.events.slice(0, n).reduce(applyEvent, fromSnapshot(fx.snapshot));

test("a core's remote machines' terminals never appear (no hub)", () => {
  const s = replay();
  assert.ok(Object.keys(s.terminals).every((a) => !a.includes("/")));
  assert.equal(s.terminals["homelab/t10"], undefined);
});

test("created adds, removed deletes, other events merge their fields", () => {
  const afterCreate = replay(2);
  assert.equal(afterCreate.terminals.t5.name, "harns-test-ev");
  assert.equal(afterCreate.terminals.t5.foreground.name, "bash", "foreground is the program running now");
  assert.deepEqual(replay(4).terminals.t5.labels, { "harns.test": "1" });
  assert.equal(replay().terminals.t5, undefined);
});

test("a blocked status is 'needs you'", () => {
  const s = replay(3);
  assert.equal(needsYou(s.terminals.t3), true);
  assert.equal(s.terminals.t3.status.kind, "permission");
  assert.equal(needsYou(s.terminals.t1), false);
});

test("events older than the state's seq change nothing", () => {
  assert.equal(replay().terminals.t1.title, "Explore-effort 0.10.0");
});

test("sub-agents nest under their parents three levels deep", () => {
  const roots = tree(replay());
  assert.deepEqual(roots.map((r) => r.terminal.address), ["t1"]);
  const [t1] = roots;
  assert.deepEqual(t1.children.map((c) => c.terminal.address), ["t2", "t3"]);
  assert.deepEqual(t1.children[1].children.map((c) => [c.terminal.address, c.depth]), [["t4", 2]]);
});

test("a restart is counted, so a viewer knows to attach again", () => {
  const s = applyEvent(fromSnapshot(fx.snapshot), { type: "restarted", terminal: "t1", seq: 200, data: { pid: 42 } });
  assert.equal(s.terminals.t1.restarts, 1);
  assert.equal(s.terminals.t1.pid, 42);
});

test("a terminal that finishes mid-turn is no longer working or waiting (hc's finished carries no status)", () => {
  const s = { seq: 0, terminals: { t1: { address: "t1", state: "live", status: { state: "blocked", app: "claude-code" } } } };
  const after = applyEvent(s, { type: "finished", terminal: "t1", seq: 1, data: { exit_code: 137 } });
  assert.equal(after.terminals.t1.state, "finished");
  assert.equal(after.terminals.t1.status, undefined);
  assert.equal(after.terminals.t1.exit_code, 137);
});

test("a sub-agent that outlives its finished parent stands on its own instead of vanishing with it", () => {
  const s = { terminals: {
    t1: { address: "t1", state: "finished", created_ms: 1 },
    t2: { address: "t2", state: "live", parent: "t1", created_ms: 2 },
  } };
  assert.deepEqual(tree(s).map((n) => [n.terminal.address, n.depth]), [["t2", 0]]);
});

test("a kept finished parent still holds its sub-agents", () => {
  const s = { terminals: {
    t1: { address: "t1", state: "finished", keep: true, created_ms: 1 },
    t2: { address: "t2", state: "live", parent: "t1", created_ms: 2 },
  } };
  assert.deepEqual(tree(s).map((n) => [n.terminal.address, n.children.map((c) => c.terminal.address)]), [["t1", ["t2"]]]);
});
