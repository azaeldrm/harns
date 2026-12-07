import test from "node:test";
import assert from "node:assert/strict";
import { WATCHER_IDLE, busyCount, watcherStep } from "../model/watcher.js";

const MIN = 60_000, H = 60 * MIN, opts = { idleStopMs: 5 * MIN, maxMs: 4 * H };
/** Runs a timeline of [minute, {active, busy, stop}] and returns the state after each. */
const run = steps => { let s = WATCHER_IDLE; return steps.map(([m, i]) => (s = watcherStep(s, { now: m * MIN, ...opts, active: false, busy: 0, ...i }))); };

test("backgrounding with a busy agent starts it; with none it doesn't", () => {
  assert.equal(run([[0, { busy: 1 }]])[0].running, true);
  assert.equal(run([[0, { busy: 0 }]])[0].running, false);
});

test("stops 5 minutes after every agent went idle (AC 22), not before", () => {
  const r = run([[0, { busy: 2 }], [10, { busy: 0 }], [14, { busy: 0 }], [15, { busy: 0 }]]);
  assert.deepEqual(r.map(s => s.running), [true, true, true, false]);
  assert.equal(r[3].reason, "idle");
});

test("an agent getting busy again resets the idle timer", () => {
  const r = run([[0, { busy: 1 }], [10, { busy: 0 }], [13, { busy: 1 }], [17, { busy: 0 }], [21, { busy: 0 }], [22, { busy: 0 }]]);
  assert.deepEqual(r.map(s => s.running), [true, true, true, true, true, false]);
});

test("never runs past 4 hours, even with agents still busy (AC 22)", () => {
  const r = run([[0, { busy: 1 }], [239, { busy: 1 }], [240, { busy: 1 }]]);
  assert.deepEqual(r.map(s => s.running), [true, true, false]);
  assert.equal(r[2].reason, "max");
});

test("Stop stops it, and it stays stopped until the app is opened again", () => {
  const r = run([[0, { busy: 1 }], [1, { busy: 1, stop: true }], [2, { busy: 1 }], [3, { active: true, busy: 1 }], [4, { busy: 1 }]]);
  assert.deepEqual(r.map(s => s.running), [true, false, false, false, true]);
  assert.equal(r[1].reason, "stopped");
});

test("opening the app stops it (the app's own links take over)", () => {
  const r = run([[0, { busy: 1 }], [5, { active: true, busy: 1 }]]);
  assert.equal(r[1].running, false);
  assert.equal(r[1].reason, "foreground");
});

test("busy counts working and blocked agents across machines", () => {
  const m = { a: { terminals: { t1: { status: { state: "working" } }, t2: { status: { state: "idle" } } } }, b: { terminals: { t1: { status: { state: "blocked" } } } } };
  assert.equal(busyCount(m), 2);
});

test("after the cap, a busy agent doesn't start a fresh watch until the app is opened (R9)", () => {
  const o = { idleStopMs: 600_000, maxMs: 4 * 3_600_000 };
  let s = watcherStep(WATCHER_IDLE, { now: 0, active: false, busy: 1, ...o });
  s = watcherStep(s, { now: o.maxMs, active: false, busy: 1, ...o });
  assert.equal(s.reason, "max");
  s = watcherStep(s, { now: o.maxMs + 15_000, active: false, busy: 1, ...o });
  assert.equal(s.running, false);
  s = watcherStep(s, { now: o.maxMs + 30_000, active: true, busy: 1, ...o });
  s = watcherStep(s, { now: o.maxMs + 45_000, active: false, busy: 1, ...o });
  assert.equal(s.running, true);
});

test("a finished terminal isn't busy, whatever status it last had", () => {
  assert.equal(busyCount({ m: { terminals: { t1: { state: "finished", status: { state: "working" } }, t2: { state: "live", status: { state: "blocked" } } } } }), 1);
});
