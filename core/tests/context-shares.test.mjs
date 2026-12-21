import { test } from "node:test";
import assert from "node:assert/strict";
import claudeCode from "../model/harnesses/claude-code.js";
import codex from "../model/harnesses/codex.js";
import opencode from "../model/harnesses/opencode.js";
import { applyRead, batchRuns, blankSession, contextShares, parseReader, readerArgs, recordedSessions } from "../model/chat/session.js";
import { runsWith } from "../model/chat/runs-with.js";

const meta = (m) => `PATH|x\nMETA|${encodeURIComponent(JSON.stringify(m))}\n`;

test("each agent's context share from brief reads, by address, from its log's tokens of the model's window", () => {
  const targets = [
    { address: "hilltop/t1", harness: claudeCode },
    { address: "hilltop/t2", harness: codex },
    { address: "hilltop/t3", harness: claudeCode },
    { address: "hilltop/t4", harness: claudeCode },
  ];
  const outs = [
    meta({ model: "claude-sonnet-5-5", context: 250000, window: 1000000 }),
    meta({ model: "gpt-6.1-sol", context: 50000, window: 200000 }),
    "PATH|\nNOTE|Waiting\n",
    null,
  ];
  assert.deepEqual(contextShares(outs, targets), { "hilltop/t1": 25, "hilltop/t2": 25 },
    "an agent without a reading (no log yet, or the read failed) is left out");
});

test("a brief read asks the reader for what the session runs with only", () => {
  const t = { harness: { reader: "codex" }, label: "Codex", pid: 7, created: 1000, cwd: "/w", remote: true };
  assert.equal(readerArgs(t, { offset: 0, brief: true }).at(-1), "--brief");
  assert.ok(!readerArgs(t, { offset: 0 }).includes("--brief"));
});

test("the sessions OpenCode reports reach the reader; Claude Code's job records don't", () => {
  const records = { ses_1: { app: "opencode", state: "working" }, job: { app: "claude-code", state: "working" } };
  assert.deepEqual(recordedSessions({ records }, opencode), ["ses_1"]);
  assert.deepEqual(recordedSessions({ records }, claudeCode), []);
  assert.deepEqual(recordedSessions(undefined, opencode), []);
  const t = { harness: { reader: "opencode" }, label: "OpenCode", pid: 7, created: 1000, cwd: "/w" };
  const args = readerArgs({ ...t, recorded: ["ses_1"] }, { offset: 0 });
  assert.equal(args[args.indexOf("--recorded") + 1], "ses_1");
  assert.ok(!readerArgs({ ...t, recorded: [] }, { offset: 0 }).includes("--recorded"));
});

test("a model named by its alias (Claude Code's settings: \"opus\") is the harness's model of that alias", () => {
  const look = runsWith({ model: "opus" }, claudeCode);
  assert.deepEqual(look.model, { id: "claude-opus-5-5", name: "Opus 5.5" });
  assert.equal(runsWith({ model: "opus[1m]" }, claudeCode).model.name, "Opus 5.5", "with a variant in brackets too");
  assert.equal(runsWith({ model: "claude-opus-5-5" }, claudeCode).model.id, "claude-opus-5-5", "an id stays itself");
  assert.equal(runsWith({ model: "opusplan" }, claudeCode).model.name, "opusplan", "an unknown alias shows as written");
});

test("a batch is split to fit the command line, in order, and an overlong list still gets a run", () => {
  const encode = (t) => Buffer.from(t).toString("base64");
  const lists = [["a".repeat(60)], ["b".repeat(60)], ["c".repeat(400)], ["d"], ["e"]];
  const runs = batchRuns(lists, 200, encode);
  assert.deepEqual(runs.flat(), lists, "every list once, in order");
  assert.deepEqual(runs.map((r) => r.length), [2, 1, 2]);
  assert.deepEqual(batchRuns([], 200, encode), []);
});

test("a context of 0 (compacted) replaces the count a client holds", () => {
  const s = blankSession();
  applyRead(s, parseReader(`PATH|x\nRESET\nMETA|${encodeURIComponent(JSON.stringify({ model: "claude-opus-5-5", context: 400000, window: 1000000 }))}\n`));
  assert.equal(runsWith(s.meta, claudeCode).context.share, 40);
  applyRead(s, parseReader(`PATH|x\nMETA|${encodeURIComponent('{"context":0}')}\n`));
  assert.equal(runsWith(s.meta, claudeCode).context, null);
  assert.equal(runsWith(s.meta, claudeCode).model.name, "Opus 5.5");
});

test("an answer that only asks for the screen leaves a conversation already found as it is", () => {
  const s = blankSession(), unsure = parseReader("NEED|screen\nPATH|\nHINT|\nNOTE|Finding\n");
  applyRead(s, unsure);
  assert.equal(s.note, "Finding", "none found yet: it says so");
  applyRead(s, parseReader(`PATH|x\nRESET\nMETA|${encodeURIComponent('{"title":"The plan"}')}\nM|user||hello\n`));
  assert.equal(applyRead(s, unsure), false);
  assert.deepEqual([s.path, s.messages.length, s.meta.title, s.note], ["x", 1, "The plan", ""]);
  applyRead(s, parseReader("PATH|\nRESET\nHINT|\nNOTE|Waiting\n"));
  assert.deepEqual([s.path, s.messages.length, s.note], ["", 0, "Waiting"], "a sure answer that there's none yet still clears it");
});
