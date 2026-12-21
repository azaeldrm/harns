import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentView, machineRows, programOf, seenLabels } from "../model/agents.js";
import { applyEvent, fromMissed, fromSnapshot, tree } from "../model/terminals.js";

test("the program comes from the agent's status, else what runs in the terminal", () => {
  assert.equal(programOf({ status: { app: "claude-code" } }), "claude-code");
  assert.equal(programOf({ foreground: { name: "codex" } }), "codex");
  assert.equal(programOf({ argv: ["sh", "-c", "…", "sh", "claude"] }), "claude-code");
  assert.equal(programOf({ foreground: { name: "lazygit" } }), null);
});

test("a card's title drops the agent's own prefix; plain terminals show their program", () => {
  assert.equal(agentView({ address: "t1", status: { app: "claude-code", state: "working" }, title: "Claude Code - Visual Revamp", cwd: "/srv/work/harns" }).title, "Visual Revamp");
  const shell = agentView({ address: "t2", foreground: { name: "lazygit", cwd: "/srv/hilltop/docker" } });
  assert.deepEqual([shell.title, shell.folder, shell.state], ["lazygit", "docker", "shell"]);
});

test("a main agy session is named by the title it logged; a sub-agent by its terminal's name; a given name and a terminal title come first", () => {
  const agy = { address: "t9", status: { app: "antigravity", state: "idle" }, name: "tbx-root", cwd: "/srv/work/tab-extreme-linux" };
  assert.equal(agentView(agy).title, "tbx-root");
  assert.equal(agentView({ ...agy, loggedTitle: "Tab Extreme Linux Orchestration Plan" }).title, "Tab Extreme Linux Orchestration Plan");
  assert.equal(agentView({ ...agy, parent: "t1", name: "tbx-source-neon", loggedTitle: "Source survey" }).title, "tbx-source-neon");
  assert.equal(agentView({ ...agy, parent: "t1", name: undefined, loggedTitle: "Source survey" }).title, "Source survey");
  assert.equal(agentView({ ...agy, loggedTitle: "Logged", labels: { "harns.title": "Mine" } }).title, "Mine");
  const cc = { address: "t3", status: { app: "claude-code", state: "idle" }, title: "Claude Code - Visual Revamp", cwd: "/srv/work/harns", name: "vr" };
  assert.equal(agentView({ ...cc, loggedTitle: "Older logged title" }).title, "Visual Revamp");
});

test("rows: agents (pinned first) with their sub-agents' lead marks, then plain terminals (the fixture's plain bash, t5)", () => {
  const fx = JSON.parse(readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf8"));
  const s = fx.events.slice(0, 2).reduce(applyEvent, fromSnapshot(fx.snapshot));
  const rows = machineRows(tree(s));
  assert.deepEqual(rows.map((r) => [r.kind, r.view.address, r.marks.join("")]), [
    ["agent", "t1", ""],
    ["sub", "t2", "├"],
    ["sub", "t3", "└"],
    ["sub", "t4", "└"],
    ["terminal", "t5", ""],
  ]);
  const t4 = rows.find((r) => r.view.address === "t4");
  assert.deepEqual(t4.marks, ["", "└"], "t4 hangs under t3, the last child, so its first level draws nothing");
});

test("the machine's line (trunk): curves into the machine's own rows only, passes sub-agents, ends at its last own row", () => {
  const fx = JSON.parse(readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf8"));
  const s = fx.events.slice(0, 2).reduce(applyEvent, fromSnapshot(fx.snapshot));
  assert.deepEqual(machineRows(tree(s)).map((r) => [r.view.address, r.trunk]), [
    ["t1", "├"], ["t2", "│"], ["t3", "│"], ["t4", "│"], ["t5", "└"],
  ]);
  const t = (x) => ({ terminal: x, children: [] });
  const rows = machineRows([{ terminal: { address: "a1", status: { app: "claude-code" } }, children: [t({ address: "a2", status: { app: "claude-code" } })] }]);
  assert.deepEqual(rows.map((r) => r.trunk), ["└", ""], "with no plain terminal, the last agent's sub-agents sit below the line's end");
});

test("finished terminals leave the tree; a live child of a finished one takes its place", () => {
  const t = (x, children = []) => ({ terminal: x, children });
  const claude = { status: { app: "claude-code" } };
  const rows = machineRows([
    t({ address: "a1", ...claude, state: "live" }),
    t({ address: "s1", state: "finished", cwd: "/srv/hilltop/docker" }),
    t({ address: "a2", ...claude, state: "finished" }, [t({ address: "a3", ...claude, state: "live" })]),
    t({ address: "s2", state: "live", foreground: { name: "bash" } }),
  ]);
  assert.deepEqual(rows.map((r) => [r.view.address, r.kind]), [["a1", "agent"], ["a3", "agent"], ["s2", "terminal"]]);
});

test("hc's finished event (no state in it) finishes the terminal; a stray state value can't hide a live one", () => {
  let s = fromSnapshot({ seq: 1, terminals: [
    { address: "p", created_ms: 1, state: "live", status: { app: "claude-code" } },
    { address: "c", created_ms: 2, state: "live", parent: "p", status: { app: "claude-code" } },
    { address: "x", created_ms: 3, state: "live" },
  ] });
  s = applyEvent(s, { type: "finished", terminal: "x", seq: 2, data: { exit_code: null, finished_ms: 9, reason: "killed", signal: 1 } });
  assert.equal(s.terminals.x.state, "finished");
  s = applyEvent(s, { type: "doc", terminal: "p", seq: 3, data: { state: "draft" } });
  assert.equal(s.terminals.p.state, "live");
  assert.deepEqual(machineRows(tree(s)).map((r) => [r.view.address, r.kind]), [["p", "agent"], ["c", "sub"]]);
});

test("a missed notice's snapshot replaces the state; one without terminals asks to resubscribe", () => {
  assert.deepEqual(Object.keys(fromMissed({ seq: 5, terminals: [{ address: "t1" }, { address: "m/t2" }] }).terminals), ["t1"]);
  assert.equal(fromMissed({ seq: 5 }), null);
});

test("done shows only until seen: herdr.seen below the turn is unseen; at it, the agent is idle", () => {
  const t = (turn, seen) => ({ address: "a", status: { app: "claude-code", state: "done" }, turn, labels: seen == null ? {} : { "herdr.seen": String(seen) } });
  assert.equal(agentView(t(77, 71)).state, "done");
  assert.equal(agentView(t(77, 77)).state, "idle");
  assert.equal(agentView(t(1, null)).state, "done");
  assert.deepEqual(seenLabels(t(77, 71)), { "herdr.seen": "77" });
  assert.equal(seenLabels(t(77, 77)), null);
  assert.equal(seenLabels({ status: { state: "working" }, turn: 3 }), null);
});

test("a finished sub-session shows no check: it reports to the agent that started it", () => {
  const sub = { address: "s", parent: "a", status: { app: "claude-code", state: "done" }, turn: 5, labels: {} };
  assert.equal(agentView(sub).state, "idle");
  assert.equal(agentView({ ...sub, status: { app: "claude-code", state: "blocked" } }).state, "blocked");
});

test("machineRows orders agents by the kept order while keeping pinned first, sub-agents under their parent, and shells last", () => {
  const claude = { status: { app: "claude-code", state: "idle" }, state: "live" };
  const s = fromSnapshot({ seq: 1, terminals: [
    { address: "t1", created_ms: 100, ...claude },
    { address: "t1s", created_ms: 110, parent: "t1", ...claude },
    { address: "t2", created_ms: 200, ...claude },
    { address: "t3", created_ms: 300, ...claude, labels: { "herdr.pinned": "1" } },
    { address: "sh", created_ms: 400, state: "live", foreground: { name: "bash" } },
  ] });
  const keyOf = (t) => `m1/${t.address}@${t.created_ms}`;
  const rows = machineRows(tree(s), ["m1/t1@100", "m1/t2@200", "m1/t3@300"], keyOf);
  assert.deepEqual(rows.map((r) => [r.kind, r.view.address, r.trunk]), [
    ["agent", "t3", "├"],
    ["agent", "t1", "├"],
    ["sub", "t1s", "│"],
    ["agent", "t2", "├"],
    ["terminal", "sh", "└"],
  ]);
});
