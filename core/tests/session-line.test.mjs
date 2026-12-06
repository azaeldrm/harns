import { test } from "node:test";
import assert from "node:assert/strict";
import claudeCode from "../model/harnesses/claude-code.js";
import antigravity from "../model/harnesses/antigravity.js";
import { modeKey, screenValue, sessionLine } from "../model/chat/session-line.js";

const meta = { model: "claude-opus-5-5", effort: "high", mode: "acceptEdits", usage: { input: 1000, cacheRead: 0, cacheWrite: 0, output: 0 } };

test("the model with the models to switch to, each with the line that switches", () => {
  const { model } = sessionLine(meta, claudeCode);
  assert.ok(model.choices.length > 1);
  const on = model.choices.filter((c) => c.on);
  assert.equal(on.length, 1);
  assert.ok(model.choices.every((c) => typeof c.line === "string" && c.line.startsWith("/model")));
});

test("the effort menu ticks what the screen showed after a tap, until the log catches up (a harness cycling efforts by key has no list)", () => {
  const plain = sessionLine(meta, claudeCode).effort;
  if (!plain.choices.length) return;
  assert.equal(plain.choices.find((c) => c.on).key, "high");
  const seen = sessionLine(meta, claudeCode, { effort: { logged: "high", text: "xhigh" } }).effort;
  assert.equal(seen.text, "xhigh");
  assert.equal(seen.choices.find((c) => c.on)?.key, "xhigh");
  assert.equal(sessionLine({ ...meta, effort: "low" }, claudeCode, { effort: { logged: "high", text: "xhigh" } }).effort.text, "low",
    "once the log moves on, what the screen showed no longer applies");
});

test("reading a value off the screen, and a mode's key from its name", () => {
  const read = { pattern: "⏵⏵ (\\w[\\w ]*?) on", names: { "accept edits": "Accept edits" }, none: "Default" };
  assert.equal(screenValue(read, "lots\n⏵⏵ accept edits on (shift+tab to cycle)"), "Accept edits");
  assert.equal(screenValue(read, "nothing here"), null);
  assert.equal(screenValue(read, "nothing here", true), "Default");
  assert.equal(modeKey({ modes: { acceptEdits: "Accept edits" } }, "accept edits"), "acceptEdits");
  assert.equal(modeKey({}, "Auto mode", "auto"), "auto");
});

test("Antigravity: its footer names the mode (none in default) and the effort; its model id carries the effort", () => {
  const foot = (left) => `>\n${"─".repeat(40)}\n? for shortcuts${" ".repeat(60)}${left}Gemini 4 Hydrogen · high`;
  const { screenMode, screenEffort } = antigravity.switching;
  assert.equal(screenValue(screenMode, foot("auto · ")), "Auto mode");
  assert.equal(screenValue(screenMode, foot("plan · ")), "Plan mode");
  assert.equal(screenValue(screenMode, foot("accept-edits · ")), "Accept edits");
  assert.equal(screenValue(screenMode, foot(""), true), "Default");
  assert.equal(screenValue(screenEffort, foot("auto · ")), "high");
  const line = sessionLine({ model: "gemini-4-hydrogen-medium", effort: "medium", context: 13481 }, antigravity);
  assert.equal(line.model.text, "Gemini 4 Hydrogen");
  assert.equal(line.model.choices[0].on, true);
  assert.equal(line.model.choices[0].line, "/model gemini-4-hydrogen-medium");
  assert.deepEqual(line.effort.choices.map((c) => [c.text, c.line]), [["low", "/effort low"], ["medium", "/effort medium"], ["high", "/effort high"], ["xhigh", "/effort xhigh"]]);
});
