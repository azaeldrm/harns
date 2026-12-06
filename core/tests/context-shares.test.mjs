import { test } from "node:test";
import assert from "node:assert/strict";
import claudeCode from "../model/harnesses/claude-code.js";
import codex from "../model/harnesses/codex.js";
import { contextShares, readerArgs } from "../model/chat/session.js";
import { runsWith } from "../model/chat/runs-with.js";

const meta = (m) => `PATH|x\nMETA|${encodeURIComponent(JSON.stringify(m))}\n`;

test("each agent's context share from brief reads, by address, from its log's tokens of the model's window", () => {
  const targets = [
    { address: "homelab/t1", harness: claudeCode },
    { address: "homelab/t2", harness: codex },
    { address: "homelab/t3", harness: claudeCode },
    { address: "homelab/t4", harness: claudeCode },
  ];
  const outs = [
    meta({ model: "claude-sonnet-5-5", context: 250000, window: 1000000 }),
    meta({ model: "gpt-6.1-sol", context: 50000, window: 200000 }),
    "PATH|\nNOTE|Waiting\n",
    null,
  ];
  assert.deepEqual(contextShares(outs, targets), { "homelab/t1": 25, "homelab/t2": 25 },
    "an agent without a reading (no log yet, or the read failed) is left out");
});

test("a brief read asks the reader for what the session runs with only", () => {
  const t = { harness: { reader: "codex" }, label: "Codex", pid: 7, created: 1000, cwd: "/w", remote: true };
  assert.equal(readerArgs(t, { offset: 0, brief: true }).at(-1), "--brief");
  assert.ok(!readerArgs(t, { offset: 0 }).includes("--brief"));
});

test("a model named by its alias (Claude Code's settings: \"opus\") is the harness's model of that alias", () => {
  const look = runsWith({ model: "opus" }, claudeCode);
  assert.deepEqual(look.model, { id: "claude-opus-5-5", name: "Opus 5.5" });
  assert.equal(runsWith({ model: "opus[1m]" }, claudeCode).model.name, "Opus 5.5", "with a variant in brackets too");
  assert.equal(runsWith({ model: "claude-opus-5-5" }, claudeCode).model.id, "claude-opus-5-5", "an id stays itself");
  assert.equal(runsWith({ model: "opusplan" }, claudeCode).model.name, "opusplan", "an unknown alias shows as written");
});
