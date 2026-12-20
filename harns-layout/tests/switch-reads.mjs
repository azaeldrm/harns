/** Verifies session-switching read hygiene: watch filtering, warm freshness, cancelled reads, background churn, and card/menu races. */
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { stage } from "./stage.mjs";

const s = stage();
const herdr = join(s.dir, "node_modules", "herdr", "index.js");
writeFileSync(herdr, readFileSync(herdr, "utf8")
  .replace("export const exec = async () => ({ code: 0, stdout: '{\"box\": \"\"}', stderr: \"\" });",
    "export const exec = async () => globalThis.execHook ? globalThis.execHook() : ({ code: 0, stdout: '', stderr: '' });")
  .replace("export const hc = async () => ({ code: 0, stdout: '{\"path\":\"/x/placed.png\"}' });",
    "export const hc = async (...a) => globalThis.hcHook ? globalThis.hcHook(...a) : ({ code: 0, stdout: '', stderr: '' });")
  .replace("terminals = () => []", "terminals = () => globalThis.terms")
  .replace(/export const focused = .*\n/, "export const focused = () => globalThis.focus;\n")
  .replace(/export const agents = .*\n/, "export const agents = () => globalThis.agentList;\n"));

globalThis.terms = [
  { address: "t1", created_ms: 1, pid: 101, turn: 1, status_ms: 100, report: { msg: "" } },
  { address: "t2", created_ms: 2, pid: 102, turn: 1, status_ms: 100, report: { msg: "Reading" } },
];
globalThis.agentList = [
  { address: "t1", tab: "tb1", space: "sp", app: "claude-code", status: "idle", activity: "", turn: 1, statusMs: 100, pane: "p1" },
  { address: "t2", tab: "tb2", space: "sp", app: "claude-code", status: "working", activity: "Reading", turn: 1, statusMs: 100, pane: "p2" },
];
globalThis.focus = { space: "sp", tab: "tb1", terminal: "t1" };

const { SessionReader, matchesWatch } = await s.load("components/session-reader.js");
const { QuestionCard } = await s.load("components/question-card.js");
const { SkillMenu } = await s.load("components/skill-menu.js");
const { chatKey } = await s.load("common.js");
const { HARNESSES } = await s.load("harnesses/index.js");

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

check("matchesWatch triggers on the active session log itself", matchesWatch("/p/proj/a.jsonl", ["/p/proj/a.jsonl"]), true);
check("matchesWatch ignores sibling session logs in the same directory", matchesWatch("/p/proj/a.jsonl", ["/p/proj/b.jsonl", "/p/proj/c.jsonl"]), false);
check("matchesWatch triggers on SQLite WAL and journal sidecars", [
  matchesWatch("/p/opencode.db", ["/p/opencode.db-wal"]),
  matchesWatch("/p/opencode.db", ["/p/opencode.db-journal"]),
], [true, true]);
check("matchesWatch triggers on watched directory overflow notifications", matchesWatch("/p/proj/a.jsonl", ["/p/proj", "/p/proj/"]), true);

const host = { card: { read() {} }, list: { following: true, follow() {} }, wake() {} };
const r = new SessionReader(host);
const tIdle = { address: "t1", created: 1, app: "claude-code", status: "idle", remote: false, label: "Claude", harness: HARNESSES["claude-code"], pid: 101 };
const k1 = chatKey(tIdle);
r.sessions.set(k1, { path: "/p/a.jsonl", hint: "", offset: 10, leaf: "", messages: [{ kind: "message" }], open: {}, readAt: Date.now() });
r.switchTo(tIdle, k1);
check("warm fresh idle local session skips forced needsFirstRead", r.needsFirstRead, false);

r.sessions.get(k1).readAt = Date.now() - 10000;
r.switchTo(tIdle, k1);
check("stale cached idle local session still sets needsFirstRead", r.needsFirstRead, true);

r.sessions.get(k1).readAt = Date.now();
r.switchTo({ ...tIdle, status: "working" }, k1);
check("working cached session still sets needsFirstRead", r.needsFirstRead, true);

r.switchTo({ ...tIdle, remote: true }, k1);
check("remote cached session still sets needsFirstRead", r.needsFirstRead, true);

let resolveExec;
globalThis.execHook = () => new Promise(res => { resolveExec = res; });
let notifies = 0;
const cx = {
  notify() { notifies++; },
  spawn(fn) { fn(cx); },
  sleep: async () => {},
  timer: { after() {} },
};
r.switchTo(tIdle, k1);
r.read(cx);
await new Promise(res => setTimeout(res, 20));
r.key = "other:session";
resolveExec({ code: 0, stdout: "PATH|/p/a.jsonl\nOFFSET|10\n", stderr: "" });
await new Promise(res => setTimeout(res, 20));
check("a read superseded by switching sessions does not fire cx.notify()", notifies, 0);
globalThis.execHook = null;

const bgReader = new SessionReader(host);
bgReader.key = k1;
let warmed = 0;
bgReader.warm = () => { warmed++; };
bgReader.noticeAgents(cx);
globalThis.terms[1] = { ...globalThis.terms[1], report: { msg: "Writing" }, status_ms: 200 };
bgReader.dueReads = [];
bgReader.noticeAgents(cx);
check("volatile background activity/statusMs updates do not queue warm reads", bgReader.dueReads.length, 0);

globalThis.terms[1] = { ...globalThis.terms[1], turn: 2 };
bgReader.noticeAgents(cx);
check("background turn changes still queue warm reads", bgReader.dueReads.length > 0 && warmed === 1, true);

let resolvePrompt;
globalThis.hcHook = () => new Promise(res => { resolvePrompt = res; });
const cardHost = { key: k1, sending: false, note: "", list: { following: true, follow() {} }, width: 900, zoom: 1 };
const card = new QuestionCard(cardHost);
let cardNotifies = 0;
const cardCx = { notify() { cardNotifies++; }, spawn(fn) { fn(cardCx); }, timer: { after() {} } };
card.read(cardCx, { ...tIdle, status: "blocked" });
await new Promise(res => setTimeout(res, 20));
cardHost.key = "t2@2:claude-code";
card.clear();
resolvePrompt({ code: 0, stdout: "Allow tool?\n1. Yes\n2. No\n", stderr: "" });
await new Promise(res => setTimeout(res, 20));
check("a stale QuestionCard.read resolving after switch does not overwrite the new session", [card.screen, card.choices, cardNotifies], ["", null, 0]);
globalThis.hcHook = null;

let skillCalls = 0;
globalThis.execHook = async () => { skillCalls++; return { code: 0, stdout: "", stderr: "" }; };
const menu = new SkillMenu({ input: { value: () => "" }, setText() {}, keepDraft() {} });
menu.warm(tIdle, "", cx, true);
check("SkillMenu.warm defers closed cold scan while session path is still being discovered", skillCalls, 0);
menu.warm(tIdle, "/p/a.jsonl", cx, false);
await new Promise(res => setTimeout(res, 10));
check("SkillMenu.warm runs once once the session path is known", skillCalls, 1);

s.cleanup();
process.exit(failed ? 1 : 0);
