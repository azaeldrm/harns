import { test } from "node:test";
import assert from "node:assert/strict";
import claudeCode from "../model/harnesses/claude-code.js";
import codex from "../model/harnesses/codex.js";
import pi from "../model/harnesses/pi.js";
import opencode from "../model/harnesses/opencode.js";
import hermes from "../model/harnesses/hermes.js";
import antigravity from "../model/harnesses/antigravity.js";
import {
  COMPACT_GRACE_MS,
  COMPACT_MS,
  compactCount,
  compactingActive,
  compactText,
  isCompactCommand,
  reconcileCompacting,
  screenCompactEnded,
  screenCompacting,
  startCompacting,
} from "../model/chat/compact.js";
import { applyRead, blankSession, liveActivity, parseReader, workingLine } from "../model/chat/session.js";
import { keyRows, withCopyRows } from "../model/chat/transcript.js";

test("isCompactCommand recognizes each harness's compaction command and leaves out previews and other commands", () => {
  for (const h of [claudeCode, codex, pi, opencode, antigravity]) {
    assert.equal(isCompactCommand("/compact", h), true, h.id);
    assert.equal(isCompactCommand("  /compact focus on tests  ", h), true, h.id);
    assert.equal(isCompactCommand("/compress", h), false, h.id);
    assert.equal(isCompactCommand("/clear", h), false, h.id);
  }
  assert.equal(isCompactCommand("/compress", hermes), true);
  assert.equal(isCompactCommand("/compress here 5", hermes), true);
  assert.equal(isCompactCommand("/compress --preview", hermes), false);
  assert.equal(isCompactCommand("/compact", hermes), false);
  assert.equal(isCompactCommand("/compact", null), true);
  assert.equal(isCompactCommand("/compress", null), true);
  assert.equal(isCompactCommand("please compact this", null), false);
});

test("compactText formats manual and auto compactions with optional pre/post token counts", () => {
  assert.equal(compactText({ trigger: "manual", pre: 131286, post: 14696 }), "Conversation compacted · 131k → 15k");
  assert.equal(compactText({ trigger: "auto", pre: 355494, post: 35913 }), "Auto-compacted conversation · 355k → 36k");
  assert.equal(compactText({ pre: 245872 }), "Conversation compacted · from 246k");
  assert.equal(compactText({ trigger: "auto" }), "Auto-compacted conversation");
  assert.equal(compactText({}), "Conversation compacted");
});

test("startCompacting stays active until a newer compaction row lands or the window elapses", () => {
  const before = [{ kind: "message", role: "assistant", text: "ok" }];
  const c = startCompacting(before, { key: "m/t1" }, 1000);
  assert.equal(compactCount(before), 0);
  assert.equal(compactingActive(c, before, 5000), true);
  assert.equal(compactingActive(c, before, 1000 + COMPACT_MS + 1), false);
  const after = [...before, { kind: "compact", text: "Conversation compacted" }];
  assert.equal(compactingActive(c, after, 5000), false);
});

test("screenCompacting spots live compaction spinners on the terminal's tail without false positives", () => {
  assert.equal(screenCompacting("❯ /compact\n✻ Compacting conversation…\n"), true);
  assert.equal(screenCompacting("> /compact\n⋮ Compacting conversation... (2s · esc to cancel)\n>\nesc to cancel   auto · Gemini 4 Neon · high"), true);
  assert.equal(screenCompacting("⠋ Auto-compacting conversation...\n"), true);
  assert.equal(screenCompacting("Compacting context…"), true);
  assert.equal(screenCompacting("Compressing context…"), true);
  assert.equal(screenCompacting("❯ /compact\n  ⎿  Compacted (ctrl+o to see full summary)\n"), false);
  assert.equal(screenCompacting("We are compacting files later.\n"), false);
  assert.equal(screenCompacting("Compacting conversation…\n" + Array.from({ length: 14 }, (_, i) => `line ${i}`).join("\n")), false);
  assert.equal(screenCompactEnded("> /compact\n  L Compaction cancelled. Conversation was not compacted.\n>"), true);
  assert.equal(screenCompactEnded("❯ /compact\n  ⎿  Compacted (ctrl+o to see full summary)"), true);
  assert.equal(screenCompactEnded("> /compact\n⋮ Compacting conversation... (2s · esc to cancel)"), false);
});

test("E|compact parses into a compact row, closes the previous response before it, and clears meta.compacting", () => {
  const s = blankSession();
  const live = `PATH|/log\nRESET\nMETA|${encodeURIComponent(JSON.stringify({ model: "claude-opus-5-5", compacting: true }))}\n` +
    `S|${encodeURIComponent(JSON.stringify({ at: 10, p: 1 }))}\nM|user||hi\n` +
    `S|${encodeURIComponent(JSON.stringify({ at: 15, id: "m1", out: 40 }))}\nM|assistant|final|hello\n`;
  applyRead(s, parseReader(live));
  assert.equal(s.meta.compacting, true);

  const done = `PATH|/log\nMETA|${encodeURIComponent(JSON.stringify({ context: 0 }))}\n` +
    `E|compact|${encodeURIComponent(JSON.stringify({ trigger: "manual", pre: 131286, post: 14696 }))}\n`;
  applyRead(s, parseReader(done));
  assert.equal(s.meta.compacting, undefined);
  assert.equal(s.messages.at(-1).kind, "compact");
  assert.equal(s.messages.at(-1).text, "Conversation compacted · 131k → 15k");

  const rows = keyRows(withCopyRows(s.messages, false));
  const kinds = rows.map((r) => r.kind);
  assert.deepEqual(kinds, ["message", "copy", "message", "copy", "compact"]);
  assert.equal(rows[3].stats.out, 40);
});

test("reconcileCompacting tracks screen spinner and clears on end, disappearance, or idle grace", () => {
  const c = startCompacting([], { key: "k1", seenScreen: false }, 1000);
  assert.equal(reconcileCompacting(c, { on: false, ended: false, working: false, now: 2000 }), c);
  assert.equal(reconcileCompacting(c, { on: false, ended: false, working: false, now: 1000 + COMPACT_GRACE_MS + 1 }), null);
  assert.equal(reconcileCompacting(c, { on: false, ended: true, working: true, now: 1500 }), null);
  const seen = reconcileCompacting(c, { on: true, ended: false, working: true, now: 1500 });
  assert.equal(seen.seenScreen, true);
  assert.equal(reconcileCompacting(seen, { on: false, ended: false, working: true, now: 2000 }), null);
});

test("liveActivity and workingLine report in-flight steps for log-driven harnesses without echoing the title", () => {
  const s = blankSession();
  const enc = (x) => encodeURIComponent(JSON.stringify(x));
  const step1 = `PATH|/log\nRESET\nMETA|${enc({ title: "Harns App Compact Command Feedback" })}\n` +
    `M|user||run checks\n` +
    `C|s2|${enc({ k: "other", d: "update_steps", l: "Run checks" })}\n` +
    `C|s3|${enc({ k: "shell", d: "npm test", l: "Run layout test suite" })}\n` +
    `C|s4|${enc({ k: "read", d: "main.js" })}\n`;
  applyRead(s, parseReader(step1));
  assert.equal(liveActivity(s.messages), "Run layout test suite (+1)");
  assert.equal(liveActivity(s.messages), "Run layout test suite (+1)");
  assert.equal(workingLine({ reported: "Harns App Compact Command Feedback", meta: s.meta, messages: s.messages, harness: antigravity, working: true }), "Run layout test suite (+1)…");

  applyRead(s, parseReader("PATH|/log\nO|s2|OK\nO|s3|passed\n"));
  assert.equal(liveActivity(s.messages), "Reading main.js");

  applyRead(s, parseReader("PATH|/log\nO|s4|contents\n"));
  assert.equal(liveActivity(s.messages), "Run checks");

  applyRead(s, parseReader("PATH|/log\nM|assistant|final|All%20done\n"));
  assert.equal(liveActivity(s.messages), "");
  assert.equal(workingLine({ reported: "Harns App Compact Command Feedback", meta: s.meta, messages: s.messages, harness: antigravity, working: true }), "Working…");
  assert.equal(workingLine({ reported: "Running tests", meta: s.meta, messages: s.messages, harness: claudeCode, working: true }), "Running tests…");
  assert.equal(workingLine({ reported: "Running tests", meta: s.meta, messages: s.messages, harness: claudeCode, working: false }), undefined);
});
