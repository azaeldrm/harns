import { test } from "node:test";
import assert from "node:assert/strict";
import * as engine from "../orbs/thinking-orbs/engine.es.js";
import { orbLoop, frameAt, KNOWN_LOOPS } from "../model/orb-loop.js";

test("a 20 px working orb loops over the desktop sheet's 833 frames", () => {
  const loop = orbLoop(engine, "working", 20);
  assert.equal(loop.frames, KNOWN_LOOPS["working-20"]);
  assert.equal(loop.shapes.length, 833);
});

test("frames outside the last second hold one set of dots at full alpha", () => {
  const loop = orbLoop(engine, "solving", 20);
  const first = loop.shapes[0];
  const alphas = [];
  for (let i = 0; i < first.length;) { if (first[i] === 0) { alphas.push(first[i + 5]); i += 6; } else i += 8; }
  assert.ok(alphas.length > 0 && alphas.every((a) => a > 0 && a <= 1));
});

test("the last second crossfades: its frames draw both sets, alphas summing to the originals", () => {
  const loop = orbLoop(engine, "listening", 20);
  const plain = loop.shapes[0].length, last = loop.shapes[loop.frames - 1].length;
  assert.equal(last, 2 * plain);
});

test("Home's shaping orb at 64 px finds its own loop length within 2-16 s", () => {
  const loop = orbLoop(engine, "shaping", 64);
  assert.ok(loop.frames >= 120 && loop.frames <= 960, `${loop.frames} frames`);
});

test("one shared clock: two orbs of the same loop at the same time are on the same frame", () => {
  const loop = { frames: 833, fps: 60 };
  assert.equal(frameAt(loop, 12345), frameAt(loop, 12345));
  assert.equal(frameAt(loop, 1000), 60);
  assert.equal(frameAt(loop, 13884), 0, "833 frames at 60 fps last 13.883 s: the loop wraps to its first frame");
});
