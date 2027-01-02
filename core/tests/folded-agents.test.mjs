import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLDED_AGENTS, attentionAgents, foldedMembers, showFoldedAgents } from "../model/folded-agents.js";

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
    attentionAgents([coreAgent("t2", "working"), coreAgent("t4", "idle"), coreAgent("t5", "shell")]),
    [],
  );
});

test("foldedMembers includes the currently selected agent alongside attention agents without duplicates", () => {
  const list = [
    desktopAgent("hilltop/t1", "blocked"),
    desktopAgent("hilltop/t2", "working"),
    desktopAgent("hilltop/t3", "idle"),
    desktopAgent("hilltop/t4", "done"),
  ];
  assert.deepEqual(foldedMembers(list, "hilltop/t3", true).map((a) => a.address), ["hilltop/t1", "hilltop/t3", "hilltop/t4"]);
  assert.deepEqual(foldedMembers(list, "hilltop/t1", true).map((a) => a.address), ["hilltop/t1", "hilltop/t4"]);
  assert.deepEqual(foldedMembers(list, null, true).map((a) => a.address), ["hilltop/t1", "hilltop/t4"]);
  assert.deepEqual(foldedMembers(list, "hilltop/t3", false).map((a) => a.address), ["hilltop/t3"]);
  assert.deepEqual(foldedMembers(list, null, false).map((a) => a.address), []);
});
