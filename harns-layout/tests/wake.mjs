import { stage } from "./stage.mjs";
const s = stage();
const { TICK_MS, Waker, earliest, glanceSignature, idOf, nextTick, targetFact, tickDue, tickSignature } = await s.load("wake.js");
const { Composer } = await s.load("components/composer.js");
const { SkillMenu } = await s.load("components/skill-menu.js");
const { SessionReader } = await s.load("components/session-reader.js");
const { ChatList } = await s.load("components/chat-list.js");
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

check("earliest skips nulls and non-numbers", earliest([null, 50, undefined, "3", 20]), 20);
check("earliest of nothing is Infinity", earliest([]), Infinity);
check("nothing pending: no tick", nextTick(1000, [null]), Infinity);
check("a deadline ahead is kept", nextTick(1000, [1500]), 1500);
check("a deadline already past waits a tick, so it can't spin", nextTick(1000, [400]), 1000 + TICK_MS);

const base = {
  focus: { space: "s", tab: "tb", terminal: "t1", shown: null, pane: "p1" }, view: "chat", active: true,
  keys: ["chat", 1, null, null, null], terminals: ["t1", "t2"],
  facts: [targetFact({ status: "working", activity: "Reading", turn: 3, statusMs: 9, pid: 7 }, "k1")], local: [0, false, "/a.jsonl"],
};
const sig = tickSignature(base);
check("the same inputs give the same signature", tickSignature({ ...base }), sig);
for (const [what, change] of [
  ["the focused tab", { focus: { ...base.focus, tab: "tb2" } }],
  ["a sub-agent shown in the pane", { focus: { ...base.focus, shown: "t9" } }],
  ["the stack's view", { view: "terminal" }],
  ["the mode", { keys: ["terminal", 1, null, null, null] }],
  ["a visit", { keys: ["chat", 2, null, null, null] }],
  ["the window's focus", { active: false }],
  ["a terminal opening", { terminals: ["t1", "t2", "t3"] }],
  ["an agent's activity", { facts: [targetFact({ status: "working", activity: "Writing", turn: 3, statusMs: 9, pid: 7 }, "k1")] }],
  ["an agent's turn", { facts: [targetFact({ status: "working", activity: "Reading", turn: 4, statusMs: 9, pid: 7 }, "k1")] }],
  ["the view's own state", { local: [1, false, "/a.jsonl"] }],
]) check(`${what} changes the signature`, tickSignature({ ...base, ...change }) !== sig, true);
check("no focus and no agent still sign", typeof tickSignature({ focus: null, facts: [targetFact(null, "")] }), "string");

const a = {}, b = {};
check("objects get ids of their own, the same each time", [idOf(a) === idOf(a), idOf(a) !== idOf(b), idOf(null)], [true, true, 0]);

{
  const timers = [];
  const cx = { timer: { after: (ms, f) => { const t = { ms, f, cancelled: false, cancel() { t.cancelled = true; } }; timers.push(t); return t; } } };
  let runs = 0;
  const w = new Waker(() => runs++);
  w.at(cx, 1500, 1000);
  w.at(cx, 1800, 1000);
  check("a later ask leaves the pending tick", timers.map(t => t.ms), [500]);
  w.at(cx, 1100, 1000);
  check("a sooner one replaces it", [timers.length, timers[0].cancelled, timers[1].ms], [2, true, 100]);
  timers[0].f(cx);
  check("a cancelled timer that fires anyway runs nothing", runs, 0);
  timers[1].f(cx);
  check("the pending one runs once", runs, 1);
  w.at(cx, 5000, 1000);
  check("after it ran, the next ask schedules afresh", timers.length, 3);
  w.at(cx, Infinity, 1000);
  check("nothing pending schedules nothing", timers.length, 3);
}

const reader = (o = {}) => Object.assign(Object.create(SessionReader.prototype), {
  dueReads: [], key: "k", reading: null, lastRead: 0, session: { messages: [{}] }, readStartedAt: 0, ...o,
});
check("an idle local agent with nothing due: no deadlines", reader({ shownState: { busy: false, remote: false } }).wakeAt(1000), []);
check("reads due are deadlines", reader({ dueReads: [{ key: "k", at: 2000 }, { machine: "m", at: 5000 }] }).wakeAt(1000), [2000, 5000]);
check("a working agent is looked at QUIET_EVERY after the last look", reader({ shownState: { busy: true }, shownChangedAt: 100, quietReadAt: 900 }).wakeAt(1000), [2400]);
check("an idle remote agent is read IDLE_REMOTE_EVERY after the last read", reader({ shownState: { remote: true }, lastRead: 700 }).wakeAt(1000), [5700]);
check("but not while a read of it is under way (its end wakes the tick)", reader({ shownState: { remote: true }, lastRead: 700, reading: "k" }).wakeAt(1000), []);
check("a slow read's cue changes on time", reader({ readStartedAt: 1000 }).wakeAt(1000), [1301, 6001]);
check("thresholds already passed aren't deadlines", reader({ readStartedAt: 1000 }).wakeAt(2000), [6001]);
check("a first read that never answers is given up LOST_AFTER", reader({ reading: "k", lastRead: 1000, session: { messages: [] } }).wakeAt(1000), [41000]);
check("sub-agent reads due on a machine still being read wait for it",
  reader({ subDue: [{ machine: "m", at: 10 }, { machine: "n", at: 20 }], subReading: new Set(["m"]) }).wakeAt(1000), [20]);
check("working sub-agents are read SUBS_EVERY", reader({ subWorking: new Set(["m"]), subReadAt: new Map([["m", 1000]]) }).wakeAt(1000), [31000]);

globalThis.window ??= { rem_size: () => 16 };
const list = new ChatList();
check("an empty list asks for nothing", (list.isEmpty = true, list.wakeAt(1000)), null);
list.isEmpty = false;
check("a scroll waiting to land asks for the next tick", list.wakeAt(1000), 1000);
Object.assign(list, { needsScroll: false, settling: false, movedAt: 900 });
check("a list that just moved is checked while it settles", list.wakeAt(1000), 1000);
check("a still one isn't", list.wakeAt(5000), null);

check("inputs changed: the tick runs now", tickDue({ now: 1000, owed: true, diagrams: true, deadlines: [5000] }), 1000);
check("only diagrams queued: a tick on, so Pele's batches stay spaced", tickDue({ now: 1000, owed: false, diagrams: true, deadlines: [] }), 1000 + TICK_MS);
check("diagrams queued and a sooner deadline past: still a tick on", tickDue({ now: 1000, owed: false, diagrams: true, deadlines: [10] }), 1000 + TICK_MS);
check("diagrams and a later deadline: the diagrams' tick first", tickDue({ now: 1000, owed: false, diagrams: true, deadlines: [3000] }), 1000 + TICK_MS);
check("nothing owed: the next deadline", tickDue({ now: 1000, owed: false, diagrams: false, deadlines: [3000] }), 3000);
check("nothing owed, nothing due: no tick", tickDue({ now: 1000, owed: false, diagrams: false, deadlines: [null] }), Infinity);
{
  // A render after the tick cleared what was owed: its signature is the one the tick saw, so nothing is owed and only
  // a deadline ahead is scheduled.
  const seen = tickSignature(base), again = tickSignature({ ...base });
  const owed = again !== seen;
  check("an identical render after a tick owes nothing", owed, false);
  check("and schedules only the deadline ahead", tickDue({ now: 1000, owed, diagrams: false, deadlines: [2500] }), 2500);
}

const g = glanceSignature({ space: "s", tab: "tb", terminal: "t1", shown: null, pane: "p1" }, "chat", ["chat", 1, null]);
check("a glance at the same things signs the same", glanceSignature({ space: "s", tab: "tb", terminal: "t1", shown: null, pane: "p1" }, "chat", ["chat", 1, null]), g);
check("a tab switch changes the glance", glanceSignature({ space: "s", tab: "tb2", terminal: "t1", pane: "p1" }, "chat", ["chat", 1, null]) !== g, true);
check("the stack switching to Terminal changes it", glanceSignature({ space: "s", tab: "tb", terminal: "t1", pane: "p1" }, "terminal", ["chat", 1, null]) !== g, true);
check("the mode changes it", glanceSignature({ space: "s", tab: "tb", terminal: "t1", pane: "p1" }, "chat", ["terminal", 1, null]) !== g, true);
check("no focus still glances", typeof glanceSignature(null, null), "string");

const composer = (o = {}) => Composer.prototype.wakeAt.call({ wantsKeys: false, queued: { owners: () => [] }, menu: { wakeAt: () => null }, ...o }, null, 1000);
check("a composer with nothing queued asks for nothing", earliest(composer()), Infinity);
check("queued messages are drained every DRAIN_EVERY", earliest(composer({ queued: { owners: () => ["k"] } })), 1500);
check("the keyboard waiting for the box asks for the next tick", earliest(composer({ wantsKeys: true })), 1000);
check("the skill menu's deadline is passed on", earliest(composer({ menu: { wakeAt: () => 31000 } })), 31000);

const harness = { skills: {} }, agent = { address: "t1", created: 1, harness };
const key = (await s.load("common.js")).sessionOf(agent);
const menuWith = (have, open = true) => SkillMenu.prototype.wakeAt.call({ lists: new Map(have ? [[key, have]] : []), view: () => open ? {} : null }, agent);
check("an open menu's list goes stale FRESH_MS after it loaded", menuWith({ at: 1000, loading: false }), 31000);
check("not while it loads (its end draws again)", menuWith({ at: 1000, loading: true }), null);
check("nor while the menu is closed", menuWith({ at: 1000, loading: false }, false), null);
check("nor before a list was asked for", menuWith(null), null);
check("no agent, no menu", SkillMenu.prototype.wakeAt.call({ lists: new Map() }, null), null);

check("a lost first read with no read time yet still gives up", reader({ reading: "k", lastRead: undefined, session: { messages: [] } }).wakeAt(1000), [40000]);
check("an idle remote agent with no read time counts from 0, as noticeAgents does", reader({ shownState: { remote: true }, lastRead: undefined }).wakeAt(1000), [5000]);

s.cleanup();
process.exit(failed ? 1 : 0);
