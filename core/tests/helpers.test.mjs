import { test } from "node:test";
import assert from "node:assert/strict";
import { age, turnDuration, uptime } from "../model/time.js";
import { overlay } from "../model/tones.js";
import { gpuLoad } from "../model/gpu-load.js";

test("times as both clients write them", () => {
  assert.deepEqual([8, 42, 185, 3720].map(turnDuration), ["8s", "42s", "3m 05s", "1h 02m"]);
  assert.deepEqual([20_000, 5 * 60_000, 3 * 3_600_000, 50 * 3_600_000].map(age), ["<1m", "5m", "3h", "2d"]);
  assert.deepEqual([540, 18720, 1807063, null].map(uptime), ["up 9m", "up 5h 12m", "up 20d 21h", ""]);
});

test("a colour laid over another, and a bad colour leaves the base", () => {
  assert.equal(overlay("#ff0000", "#0000ff", 0.25), "#4000bf");
  assert.equal(overlay("#ff0000", "#0000ff", 1), "#ff0000");
  assert.equal(overlay("red", "#0000ff", 0.5), "#0000ff");
});

test("a GPU line as an id and a load", () => {
  assert.deepEqual(gpuLoad("GPU-1234, 87"), { id: "GPU-1234", load: 87 });
  assert.deepEqual(gpuLoad("GPU-1234"), { id: "GPU-1234", load: null });
});
