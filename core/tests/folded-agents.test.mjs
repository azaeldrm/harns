import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLDED_AGENTS, attentionAgents, keepsFold, showFoldedAgents } from "../model/folded-agents.js";

const desktopAgent = (address, status) => ({ address, status });
const coreAgent = (address, state) => ({ address, state });

test("a folded machine shows only blocked and unseen done agents, in order", () => {
  const list = [
    desktopAgent("hilltop/t1", "blocked"),
    desktopAgent("hilltop/t2", "working"),
    desktopAgent("hilltop/t3", "done"),
    desktopAgent("hilltop/t4", "idle"),
    desktopAgent("hilltop/t5", "blocked"),
  ];
  assert.deepEqual(attentionAgents(list).map((a) => a.address), ["hilltop/t1", "hilltop/t3", "hilltop/t5"]);
});

test("checking a done agent or answering a blocked one takes it out of the folded list", () => {
  const list = [
    desktopAgent("hilltop/t3", "idle"),
    desktopAgent("hilltop/t1", "working"),
    desktopAgent("hilltop/t5", "done"),
  ];
  assert.deepEqual(attentionAgents(list).map((a) => a.address), ["hilltop/t5"]);
});

test("nothing to attend to shows nothing", () => {
  assert.deepEqual(attentionAgents([desktopAgent("hilltop/t2", "working"), desktopAgent("hilltop/t4", "idle")]), []);
});

test("folded attention is on unless the sidebar setting turns it off", () => {
  assert.equal(FOLDED_AGENTS, "harness.folded-agents");
  assert.deepEqual(
    [showFoldedAgents(undefined), showFoldedAgents(null), showFoldedAgents(true), showFoldedAgents(false)],
    [true, true, true, false],
  );
});

test("selecting a visible attention agent keeps its machine folded, but a sub-agent or hidden agent unfolds it", () => {
  const list = [
    desktopAgent("hilltop/t1", "blocked"),
    desktopAgent("hilltop/t2", "working"),
    desktopAgent("hilltop/t3", "done"),
    desktopAgent("hilltop/t4", "idle"),
    desktopAgent("hilltop/t5", "blocked"),
  ];
  assert.deepEqual(
    [
      keepsFold(list, "hilltop/t1"),
      keepsFold(list, "hilltop/t3"),
      keepsFold(list, "hilltop/t2"),
      keepsFold(list, "hilltop/t4"),
      keepsFold(list, "hilltop/t1", true),
      keepsFold(list, "hilltop/t1", false, false),
    ],
    [true, true, false, false, false, false],
  );
});

test("supports core agentView shape using state instead of status", () => {
  const list = [
    coreAgent("t1", "blocked"),
    coreAgent("t2", "working"),
    coreAgent("t3", "done"),
    coreAgent("t4", "idle"),
    coreAgent("t5", "shell"),
  ];
  assert.deepEqual(attentionAgents(list).map((a) => a.address), ["t1", "t3"]);
  assert.deepEqual(
    [
      keepsFold(list, "t1"),
      keepsFold(list, "t3"),
      keepsFold(list, "t2"),
      keepsFold(list, "t4"),
      keepsFold(list, "t5"),
      keepsFold(list, "t1", true),
      keepsFold(list, "t1", false, false),
    ],
    [true, true, false, false, false, false, false],
  );
  assert.deepEqual(
    attentionAgents([coreAgent("t2", "working"), coreAgent("t4", "idle"), coreAgent("t5", "shell")]),
    [],
  );
});

test("keepsFold returns false for missing or empty selection even when entries lack an address", () => {
  const missingAddr = [{ status: "blocked" }, { state: "done" }];
  assert.deepEqual(
    [
      keepsFold(missingAddr, undefined),
      keepsFold(missingAddr, null),
      keepsFold(missingAddr, ""),
      keepsFold([desktopAgent("hilltop/t1", "blocked")], undefined),
    ],
    [false, false, false, false],
  );
});
