import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentView, machineRows, programOf } from "../model/agents.js";
import { applyEvent, fromSnapshot, tree } from "../model/terminals.js";

test("the program comes from the agent's status, else what runs in the terminal", () => {
  assert.equal(programOf({ status: { app: "claude-code" } }), "claude-code");
  assert.equal(programOf({ foreground: { name: "codex" } }), "codex");
  assert.equal(programOf({ argv: ["sh", "-c", "…", "sh", "claude"] }), "claude-code");
  assert.equal(programOf({ foreground: { name: "lazygit" } }), null);
});

test("a card's title drops the agent's own prefix; plain terminals show their program", () => {
  assert.equal(agentView({ address: "t1", status: { app: "claude-code", state: "working" }, title: "Claude Code - Visual Revamp", cwd: "/srv/code/harns" }).title, "Visual Revamp");
  const shell = agentView({ address: "t2", foreground: { name: "lazygit", cwd: "/srv/homelab/docker" } });
  assert.deepEqual([shell.title, shell.folder, shell.state], ["lazygit", "docker", "shell"]);
});

test("rows: agents (pinned first) with their sub-agents' lead marks, then plain terminals", () => {
  const fx = JSON.parse(readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf8"));
  const s = fx.events.slice(0, 2).reduce(applyEvent, fromSnapshot(fx.snapshot)); // + a plain bash terminal t5
  const rows = machineRows(tree(s));
  assert.deepEqual(rows.map((r) => [r.kind, r.view.address, r.marks.join("")]), [
    ["agent", "t1", ""],
    ["sub", "t2", "├"],
    ["sub", "t3", "└"],
    ["sub", "t4", "└"], // marks ["", "└"]: under t3, the last child, so its first level draws nothing
    ["terminal", "t5", ""],
  ]);
  const t4 = rows.find((r) => r.view.address === "t4");
  assert.deepEqual(t4.marks, ["", "└"], "t4 hangs under t3, the last child, so its first level draws nothing");
});
