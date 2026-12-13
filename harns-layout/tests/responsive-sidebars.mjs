import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FOLDED_LEFT, FOLDED_RIGHT, SIDEBAR_WIDTH, draggedWidth, fitSidebars, rightFits, workspaceWidth }
  from "../layouts/harns/mods/harns-chrome/responsive-sidebars.js";

const layout = JSON.parse(readFileSync(new URL("../layouts/harns/layouts/harns.json", import.meta.url), "utf8"));
for (const id of ["sidebar", "right"]) {
  assert.equal(layout.children.find(block => block.id === id).size.px, SIDEBAR_WIDTH,
    "the layout starts at the same width that a divider double-click restores");
}

const sidebar = { size: { px: 268 } };
const right = { size: { px: 340 }, hidden: false };
const stored = new Map();
const commands = [];
let previousWidth;
const shared = key => stored.get(key);

const resize = width => {
  commands.length = 0;
  fitSidebars({ width, previousWidth, sidebar, right, rail: 52, shared,
    setShared: (key, value) => stored.set(key, value),
    run: (name, args) => {
      commands.push([name, args]);
      if (name === "layout.resize") sidebar.size.px = args.px;
      else right.hidden = name === "layout.hide";
    } });
  previousWidth = width;
  return commands;
};

assert.deepEqual(resize(1200), [], "both open sidebars fit");
assert.deepEqual(resize(950), [["layout.hide", { id: "right" }]], "the right panel folds first");
assert.equal(shared(FOLDED_RIGHT), true);
assert.deepEqual(resize(650), [["layout.resize", { id: "sidebar", px: 52 }]], "the left folds to its rail");
assert.equal(shared(FOLDED_LEFT), 268);
assert.deepEqual(resize(793), [], "the left stays folded within the margin");
assert.deepEqual(resize(825), [["layout.resize", { id: "sidebar", px: 268 }]], "the left regains its prior width first");
assert.deepEqual(resize(1140), [], "the right stays folded within the margin");
assert.deepEqual(resize(1200), [["layout.show", { id: "right" }]], "the right reopens");

right.hidden = true;
sidebar.size.px = 52;
assert.deepEqual(resize(620), []);
assert.deepEqual(resize(1250), [], "manually closed panels stay closed when the window widens");
assert.deepEqual(resize(620), []);
right.hidden = false;
assert.deepEqual(resize(620), [], "a manual action can open a panel at the current width");
assert.deepEqual(resize(625), [["layout.hide", { id: "right" }]], "the next resize protects the chat again");
right.hidden = false;
assert.deepEqual(resize(625), []);
assert.equal(shared(FOLDED_RIGHT), null, "a manual reopen clears the automatic fold");

assert.equal(rightFits(950, { size: { px: 52 } }, right, 268), false,
  "a recalled right view leaves room for the automatically folded left sidebar");
assert.equal(rightFits(950, sidebar, right, null), true,
  "a recalled right view can use the space left by a manually folded sidebar");
assert.equal(draggedWidth({ id: "sidebar" }, 340, 45), 385);
assert.equal(draggedWidth({ id: "right" }, 340, -35), 375);
assert.equal(draggedWidth({ id: "sidebar", min: 44 }, 100, -90), 44);
assert.equal(draggedWidth({ id: "right", max: 900 }, 850, -60), 900);
globalThis.window = { viewport_size: () => ({ width: 1200 }) };
assert.equal(workspaceWidth(() => ({ zoom: 1.25 })), 960);
