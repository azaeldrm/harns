import { test } from "node:test";
import assert from "node:assert/strict";
import { hcFrom, hcNotice, senderName } from "../model/chat/hc-notes.js";
import { applyRead, blankSession, parseReader } from "../model/chat/session.js";
import { lastUserMessage } from "../model/chat/pending.js";

const enc = encodeURIComponent;

test("a message another agent sent: its sender (address, name, machine) and its text", () => {
  assert.deepEqual(hcFrom('<hc from="t8q sdk57-impl">Done: tests pass</hc>'), { from: { address: "t8q", machine: null, name: "sdk57-impl" }, text: "Done: tests pass" });
  assert.deepEqual(hcFrom('<hc from="azael-zenbook/t6v">hi</hc>').from, { address: "azael-zenbook/t6v", machine: "azael-zenbook", name: null });
  assert.equal(hcFrom("plain text"), null);
  // named for the person: the session's title (the client's lookup) while it's known, hc's name, else "another agent"
  const titles = { t3h: "Murmur review", "homelab/t6v": "Skills pull" };
  const titleOf = (a) => titles[a] ?? null;
  assert.equal(senderName({ address: "t3h", name: null }, titleOf), "Murmur review");
  assert.equal(senderName({ address: "t9z", name: "sdk57-impl" }, titleOf), "sdk57-impl");
  assert.equal(senderName({ address: "t9z", name: null }, titleOf), "another agent");
  assert.equal(senderName({ address: "t6v", name: null }, titleOf, "homelab"), "Skills pull"); // a bare address on the chat's machine
});

test("hc's notices: what happened, without its read pointer, and the terminal it's about", () => {
  assert.deepEqual(hcNotice("<hc>t1pm exited (signal 1). Read: hc read t1pm</hc>"), { text: "t1pm exited (signal 1)", terminal: "t1pm" });
  assert.deepEqual(hcNotice("<hc>t9x explore-20b is blocked (question). See: hc read t9x</hc>"), { text: "t9x explore-20b is blocked (question)", terminal: "t9x" });
  assert.equal(hcNotice('<hc from="t3h">x</hc>'), null);
  // with the terminal's last lines: the line says what happened, nothing more
  assert.deepEqual(hcNotice("<hc>t1px harns-hc-test exited (exit 0). Last lines:\nsh: 1: hc: not found\nRead: hc read t1px</hc>"), { text: "t1px harns-hc-test exited (exit 0)", terminal: "t1px" });
});

test("the session model: a notice is a row of its own, a sent message keeps its sender, neither counts as the person's", () => {
  const s = blankSession();
  applyRead(s, parseReader([
    "PATH|p",
    `M|user||${enc("Fix the tests")}`,
    `M|user||${enc("<hc>t1pm exited (signal 1). Read: hc read t1pm</hc>")}`,
    `M|user||${enc('<hc from="t8q sdk57-impl">Done</hc>')}`,
  ].join("\n") + "\n"));
  const [mine, notice, sent] = s.messages;
  assert.equal(mine.text, "Fix the tests");
  assert.deepEqual([notice.kind, notice.text, notice.terminal], ["notice", "t1pm exited (signal 1)", "t1pm"]);
  assert.deepEqual([sent.kind, sent.role, sent.text, sent.from.name], ["message", "user", "Done", "sdk57-impl"]);
  assert.equal(lastUserMessage(s.messages), mine, "a notice or another agent's message isn't the person's latest");
});

test("a transcript kept from before (raw <hc> text) reads the same once applied", () => {
  const s = blankSession();
  applyRead(s, { path: "p", reset: true, added: [
    { kind: "message", role: "user", phase: "", text: "<hc>t1pm exited (signal 1). Read: hc read t1pm</hc>" },
    { kind: "message", role: "user", phase: "", text: '<hc from="t3h">steer</hc>' },
  ], note: "" });
  assert.deepEqual(s.messages.map((m) => [m.kind, m.text, m.from?.address ?? null]), [["notice", "t1pm exited (signal 1)", null], ["message", "steer", "t3h"]]);
});
