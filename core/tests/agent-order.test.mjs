import { test } from "node:test";
import assert from "node:assert/strict";
import { ORDER_TTL_MS, moveTo, normalizeStatus, sortByOrder, toTop, track } from "../model/agent-order.js";

test("seeds the order from the first list and records each agent's normalized state", () => {
  const r = track([], {}, [
    { key: "a", status: "working" },
    { key: "b", status: "done" },
    { key: "c", status: "blocked" },
  ], 1000);
  assert.deepEqual(r.order, ["a", "b", "c"]);
  assert.deepEqual(r.changed, {
    a: { s: "working", at: 1000 },
    b: { s: "idle", at: 1000 },
    c: { s: "blocked", at: 1000 },
  });
  assert.equal(r.orderChanged, true);
  assert.equal(r.changedDirty, true);
});

test("an unchanged list reuses both references without marking anything dirty", () => {
  const first = track([], {}, [{ key: "a", status: "idle" }, { key: "b", status: "working" }], 1000);
  const next = track(first.order, first.changed, [{ key: "a", status: "done" }, { key: "b", status: "working" }], 2000);
  assert.equal(next.order, first.order);
  assert.equal(next.changed, first.changed);
  assert.equal(next.orderChanged, false);
  assert.equal(next.changedDirty, false);
});

test("new, blocked and finished agents rise to the top; viewing a done agent or starting work does not", () => {
  let s = track([], {}, [
    { key: "a", status: "idle" },
    { key: "b", status: "working" },
    { key: "c", status: "idle" },
  ], 1000);

  s = track(s.order, s.changed, [
    { key: "a", status: "idle" },
    { key: "b", status: "done" },
    { key: "c", status: "idle" },
  ], 2000);
  assert.deepEqual(s.order, ["b", "a", "c"]);
  assert.equal(s.changed.b.s, "idle");

  s = track(s.order, s.changed, [
    { key: "a", status: "working" },
    { key: "b", status: "idle" },
    { key: "c", status: "idle" },
  ], 3000);
  assert.deepEqual(s.order, ["b", "a", "c"]);

  s = track(s.order, s.changed, [
    { key: "a", status: "working" },
    { key: "b", status: "idle" },
    { key: "c", status: "blocked" },
  ], 4000);
  assert.deepEqual(s.order, ["c", "b", "a"]);

  s = track(s.order, s.changed, [
    { key: "a", status: "working" },
    { key: "b", status: "idle" },
    { key: "c", status: "idle" },
  ], 5000);
  assert.deepEqual(s.order, ["c", "b", "a"]);

  s = track(s.order, s.changed, [
    { key: "a", status: "idle" },
    { key: "b", status: "idle" },
    { key: "c", status: "idle" },
  ], 6000);
  assert.deepEqual(s.order, ["a", "c", "b"]);

  s = track(s.order, s.changed, [
    { key: "a", status: "idle" },
    { key: "b", status: "idle" },
    { key: "c", status: "idle" },
    { key: "d", status: "working" },
  ], 7000);
  assert.deepEqual(s.order, ["d", "a", "c", "b"]);
});

test("several newly arriving agents go ahead of existing ones, the last listed first", () => {
  const first = track([], {}, [{ key: "m1/t1@1", status: "idle" }], 1000);
  const next = track(first.order, first.changed, [
    { key: "m1/t1@1", status: "idle" },
    { key: "m2/t2@200", status: "idle" },
    { key: "m2/t3@300", status: "idle" },
  ], 2000);
  assert.deepEqual(next.order, ["m2/t3@300", "m2/t2@200", "m1/t1@1"]);
});

test("prunes vanished entries only after 30 days, and never prunes live ones", () => {
  const start = 1000;
  let s = track([], {}, [
    { key: "live", status: "idle" },
    { key: "gone", status: "idle" },
  ], start);

  s = track(s.order, s.changed, [{ key: "live", status: "idle" }], start + ORDER_TTL_MS);
  assert.deepEqual(s.order, ["live", "gone"]);
  assert.ok(s.changed.gone);

  s = track(s.order, s.changed, [{ key: "live", status: "idle" }], start + ORDER_TTL_MS + 1);
  assert.deepEqual(s.order, ["live"]);
  assert.equal(s.changed.gone, undefined);
  assert.ok(s.changed.live);
  assert.equal(s.orderChanged, true);
  assert.equal(s.changedDirty, true);
});

test("toTop moves a key to the front and is a no-op when already first", () => {
  const order = ["a", "b", "c"];
  assert.equal(toTop(order, "a"), order);
  assert.deepEqual(toTop(order, "c"), ["c", "a", "b"]);
  assert.deepEqual(toTop(order, "d"), ["d", "a", "b", "c"]);
});

test("moveTo reorders before or after a target and respects group boundaries", () => {
  const groupOf = (k) => (k.includes("/") ? k.split("/")[0] : "");
  const order = ["m1/a", "m2/x", "m1/b", "m1/c"];
  assert.deepEqual(moveTo(order, "m1/a", "m1/c", true, groupOf), ["m2/x", "m1/b", "m1/c", "m1/a"]);
  assert.deepEqual(moveTo(order, "m1/c", "m1/a", false, groupOf), ["m1/c", "m1/a", "m2/x", "m1/b"]);
  assert.equal(moveTo(order, "m1/a", "m2/x", true, groupOf), order);
  assert.equal(moveTo(order, "m1/a", "m1/a", true, groupOf), order);
  assert.equal(moveTo(order, "m1/a", "m1/missing", false, groupOf), order);
  const same = ["a", "b", "c"];
  assert.equal(moveTo(same, "a", "b", false), same);
});

test("sortByOrder follows the saved order and places unknown keys ahead in their input order", () => {
  const items = [{ k: "new1" }, { k: "a" }, { k: "new2" }, { k: "b" }, { k: "c" }];
  assert.deepEqual(
    sortByOrder(items, ["c", "a", "b"], (x) => x.k).map((x) => x.k),
    ["new1", "new2", "c", "a", "b"],
  );
  assert.equal(normalizeStatus("done"), "idle");
  assert.equal(normalizeStatus("working"), "working");
});

test("agents rising together keep the desktop's order: the last one listed ends up first", () => {
  const r = track(["a"], { a: { s: "idle", at: 0 } }, [{ key: "a", status: "idle" }, { key: "b", status: "working" }, { key: "c", status: "working" }], 1);
  assert.deepEqual(r.order, ["c", "b", "a"]);
});
