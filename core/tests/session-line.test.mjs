import { test } from "node:test";
import assert from "node:assert/strict";
import claudeCode from "../model/harnesses/claude-code.js";
import antigravity from "../model/harnesses/antigravity.js";
import codex from "../model/harnesses/codex.js";
import pi from "../model/harnesses/pi.js";
import hermes from "../model/harnesses/hermes.js";
import { lineMeta, modeKey, screenMeta, screenValue, sessionLine } from "../model/chat/session-line.js";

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

test("before the log: the model, mode and effort the start screen shows, and nothing it doesn't", () => {
  const start = [
    " ▐▛███▛█   Claude Code v2.1.334",
    "▝▜██████▀  Opus 5.5 · Claude Max",
    " ▝▝   ▝▝   ~\\Programming\\harns",
    "─".repeat(40),
    "❯ Try \"edit <filepath> to…\"",
    "─".repeat(40),
    "  ⏵⏵ auto mode on (shift+tab to cycle)",
  ].join("\n");
  assert.deepEqual(screenMeta(claudeCode, start), { model: "claude-opus-5-5", mode: "auto" });
  const line = sessionLine(screenMeta(claudeCode, start), claudeCode);
  assert.deepEqual([line.model.text, line.mode.text, line.effort, line.context], ["Opus 5.5", "Auto mode", null, null]);
  assert.ok(line.model.choices.length > 1, "the model can be switched before the first message");
  assert.deepEqual(screenMeta(claudeCode, "Claude Code v2.1.334\nloading…"), {}, "a screen still starting gives nothing");
  assert.deepEqual(screenMeta(claudeCode, "Sonnet 5.55 and NotOpus 5.5"), {}, "a model's name only as a whole word");
  assert.deepEqual(screenMeta({ switching: { screenMode: { pattern: "(Plan mode)", none: "Default mode" } } }, "nothing"), {},
    "a pattern's none isn't taken before the log");
  const agy = `>\n${"─".repeat(40)}\n? for shortcuts${" ".repeat(40)}plan · Gemini 4 Hydrogen · high`;
  assert.deepEqual(screenMeta(antigravity, agy), { model: "gemini-4-hydrogen", mode: "plan", effort: "high" });
});

test("before the log, harnesses without a model list: what Codex, Pi and Hermes show, as they write it", () => {
  const codexStart = [">_ OpenAI Codex (v0.174.0)", "   ~\\Programming\\harns", "", "› Ask Codex to do anything", "",
    "  GPT-6.1-Sol low · ~\\Programming\\harns", "  ← for agents · ? for shortcuts"].join("\n");
  assert.deepEqual(screenMeta(codex, codexStart), { model: "GPT-6.1-Sol", effort: "low" });
  assert.deepEqual(screenMeta(codex, "  GPT-6.1-Sol · ~/srv"), { model: "GPT-6.1-Sol" }, "a model with no effort shown");
  const piStart = [" Packages:", " - pi-web-access", "─".repeat(40),
    " π Maya-XS (local) •  high •  harns-cap                     0/1M (0.0%) ─────", "─".repeat(40), " >", "─".repeat(40)].join("\n");
  assert.deepEqual(screenMeta(pi, piStart), { model: "Maya-XS", effort: "high" });
  assert.equal(screenValue(pi.switching.screenEffort, "Thinking level: medium"), "medium", "Shift+Tab's message still reads");
  const hermesBar = "❯ \n" + "─".repeat(40) + "\n ☤ Maya-XS · ~361K/1M · [███░░░░░░░] ~34% · ◎ 96.7% · ~/workspace      / commands";
  assert.deepEqual(screenMeta(hermes, hermesBar), { model: "Maya-XS" });
  assert.equal(sessionLine(screenMeta(codex, codexStart), codex).model.text, "GPT-6.1-Sol", "shown as the screen writes it");
});

test("Antigravity: its footer names the mode (none in default) and the effort; its model id carries the effort", () => {
  const foot = (left) => `>\n${"─".repeat(40)}\n? for shortcuts${" ".repeat(60)}${left}Gemini 4 Hydrogen · high`;
  const { screenMode, screenEffort } = antigravity.switching;
  assert.equal(screenValue(screenMode, foot("auto · ")), "Auto mode");
  assert.equal(screenValue(screenMode, foot("plan · ")), "Plan mode");
  assert.equal(screenValue(screenMode, foot("accept-edits · ")), "Accept edits");
  assert.equal(screenValue(screenMode, foot(""), true), "Default");
  assert.equal(screenValue(screenEffort, foot("auto · ")), "high");
  assert.equal(screenValue(screenEffort, foot("")), "high", "in default mode too, where the footer names no mode");
  assert.deepEqual(screenMeta(antigravity, foot("")), { model: "gemini-4-hydrogen", effort: "high" });
  assert.equal(screenValue(screenEffort, "a line ending · high\nmore below"), "high", "the effort ends its line");
  const line = sessionLine({ model: "gemini-4-hydrogen-medium", effort: "medium", context: 13481 }, antigravity);
  assert.equal(line.model.text, "Gemini 4 Hydrogen");
  assert.equal(line.model.choices[0].on, true);
  assert.equal(line.model.choices[0].line, "/model gemini-4-hydrogen-medium");
  assert.deepEqual(line.effort.choices.map((c) => [c.text, c.line]), [["low", "/effort low"], ["medium", "/effort medium"], ["high", "/effort high"], ["xhigh", "/effort xhigh"]]);
});

test("the line's values: settings under the log under the screen before the first message; then the log", () => {
  const start = { model: "opus", effort: "high" };
  assert.deepEqual(lineMeta({ start }, null, false), start);
  assert.deepEqual(lineMeta({ start }, { model: "claude-sonnet-5-5", mode: "auto" }, false), { model: "claude-sonnet-5-5", effort: "high", mode: "auto" },
    "a model given on the command line shows on the screen only");
  assert.deepEqual(lineMeta({ start }, { mode: "auto" }, true), { ...start, mode: "auto" }, "sent, not answered yet: the line stays");
  assert.deepEqual(lineMeta({ start, model: "claude-haiku-5-5", effort: null }, { mode: "auto" }, true), { model: "claude-haiku-5-5" },
    "once the log names the model, neither settings nor the old screen fill in");
});

test("a model written as the screen shows it is the listed one, so its menu works", () => {
  const models = [{ id: "gpt-6.1-sol", name: "GPT-6.1-Sol", efforts: ["low", "high"] }];
  const line = sessionLine({ model: "GPT-6.1-Sol", effort: "low", models }, codex);
  assert.equal(line.model.id, "gpt-6.1-sol");
  assert.equal(line.model.choices[0].on, true);
});
