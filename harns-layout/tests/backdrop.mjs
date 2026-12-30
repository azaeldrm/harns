import { readFileSync } from "node:fs";
import { SCENES, sceneFor } from "../scripts/backdrop/scenes/index.js";
import { nextBackdrop, NO_BACKDROP } from "../src/shared/backdrop-scenes.js";
import { rowRuns, frameRuns } from "../scripts/backdrop/runs.js";
import { SharkCells } from "../scripts/backdrop/scenes/sharks/cells.js";
import { Palette } from "../scripts/backdrop/palette.js";
import { World } from "../scripts/backdrop/vendor/ascii-sharks/world.js";
import { cellSize } from "../scripts/backdrop/config.js";
import { stage } from "./stage.mjs";
import { pickSharks } from "../scripts/backdrop/scenes/sharks/config.js";
import { KINDS } from "../scripts/backdrop/scenes/sharks/shapes.js";
let failed = 0;
const check = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${what}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const row = (g, f, b) => rowRuns([...g], [...f].map(x => x === "." ? null : x), [...b].map(x => x === "." ? null : x), g.length, 0)
  .map(u => [u.col, u.text, u.fg, u.bg]);
check(row("          ", "..........", ".........."), [], "an empty row draws nothing");
check(row("  - -  -  ", "..a.a..a..", ".........."), [[2, "- -  -", "a", null]], "fish of one colour and the spaces between them are one run, trimmed at both ends");
check(row(" -- -     ", ".ab.b.....", ".........."), [[1, "-", "a", null], [2, "- -", "b", null]], "a new colour starts a new run");
check(row("  St  ", "..xy..", "..PP.."), [[2, "S", "x", "P"], [3, "t", "y", "P"]], "on one background, glyphs of two colours are two runs");
check(row("  :;  ", "..xx..", "..PQ.."), [[2, ":", "x", "P"], [3, ";", "x", "Q"]], "a background change ends a run");
check(row("   ", "...", ".P."), [[1, " ", null, "P"]], "a blank cell with a background still draws");

const theme = { background: "#080a0b", foreground: "#dededb", accent: "#e9aa35", done: "#10a7a7" };
const pal = new Palette(theme);
check([pal.mix(255, 255, 255, 0), pal.mix(255, 255, 255, 1)], ["#080c0c", "#fcfcfc"], "colours mix over the background, rounded");
check(pal.mix(10, 200, 30, 0.5) === pal.mix(10, 200, 30, 0.5), true, "the same colour is the same string");

const sharks = pickSharks(() => 0.5);
check([sharks.length, new Set(sharks.map(x => x.kind)).size, sharks.every(x => KINDS.includes(x.kind))], [3, 3, true], "three sharks, all of different known kinds");

const { cw, ch } = cellSize();
const world = new World([{ kind: "hammerhead", size: 1.6 }, { kind: "tiger", size: 1.3 }, { kind: "zebra", size: 1.1 }]);
const cells = new SharkCells();
cells.resize(1200, 640, cw, ch);
world.resize(1200, 640, cw, ch);
cells.setDim(0.45);
for (let f = 0; f < 60; f++) { world.step(1 / 24); world.step(1 / 24); cells.frame(world, 1 / 12, pal); }
const n = cells.cols * cells.rows;
let shark = 0, fish = 0;
for (let i = 0; i < n; i++) { if (cells.bg[i]) shark++; else if (cells.glyph[i] === "-") fish++; }
check([cells.cols, cells.rows], [Math.ceil(1200 / cw), Math.ceil(640 / ch)], "the grid covers the page");
check([shark > 50, fish > 20], [true, true], "sharks and fish are drawn");
check(cells.alpha.toFixed(3), "0.417", "the whole scene is dimmed evenly, in twelfths");
const runs = frameRuns(cells);
check(runs.length, cells.rows, "a list of runs per row");
check(runs.flat().every(u => u.text.length === u.len && u.len > 0), true, "every run's text fills its cells");



for (const entry of SCENES) {
  const scene = entry.make();
  scene.resize(1200, 640, cw, ch); scene.setDim(0.3);
  scene.pointer.active = true; scene.pointer.x = 300; scene.pointer.y = 200;
  for (let f = 0; f < 90; f++) { if (f === 40) scene.splash(600, 320); scene.frame(1 / 30, pal); }
  const g = scene.grid, drawn = g.glyph.filter(x => x !== " ").length;
  const ok = frameRuns(g).flat().every(u => u.text.length === u.len && u.len > 0);
  check([drawn > 20, ok, g.cols * g.rows === g.glyph.length], [true, true, true], `${entry.label}: draws on the whole grid, as runs that fill their cells`);
}
const steps = [{ on: true, id: "sharks" }];
for (let i = 0; i < SCENES.length + 1; i++) steps.push(nextBackdrop(steps.at(-1).on, steps.at(-1).id));
check(steps.map(x => x.on ? x.id : NO_BACKDROP.id), [...SCENES.map(x => x.id), "none", "sharks"], "the button steps through every scene, then no background, then the first again");
check(nextBackdrop(true, "nope"), { on: true, id: SCENES[1].id }, "an unknown scene steps on as the first");
check([sceneFor("nope").id, sceneFor(undefined).id], ["sharks", "sharks"], "an unknown or missing scene is the sharks");

for (const { id } of SCENES) {
  const read = suffix => readFileSync(new URL(`../layouts/harns/mods/agent-chat/scenes/${id}${suffix}.webp`, import.meta.url));
  const clip = read(""), still = read(".still");
  let frames = 0, duration = 0;
  for (let cursor = 12; cursor + 8 <= clip.length;) {
    const size = clip.readUInt32LE(cursor + 4);
    if (clip.toString("ascii", cursor, cursor + 4) === "ANMF") {
      frames++;
      duration += clip.readUIntLE(cursor + 20, 3);
    }
    cursor += 8 + size + (size % 2);
  }
  const animated = still.toString("ascii", 12, 16) === "VP8X" && Boolean(still[20] & 2);
  check([frames, duration, animated], [72, 6000, false], `${id}: packages a six-second native loop and a still frame`);
}

const s = stage();
const { coverRect, SCENE_W, SCENE_H } = await s.load("backdrop-image.js");
const roundedRect = r => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]));
check([SCENE_W, SCENE_H], [480, 480], "the scenes are square");
check(roundedRect(coverRect(1920, 1080)), { left: 0, top: -420, w: 1920, h: 1920 }, "a square scene covers a landscape pane at the pane's width, cropped evenly at the top and bottom");
check(roundedRect(coverRect(960, 960)), { left: 0, top: 0, w: 960, h: 960 }, "a square pane is filled exactly");
check(roundedRect(coverRect(480, 960)), { left: -240, top: 0, w: 960, h: 960 }, "a portrait pane is covered at the pane's height, cropped evenly at the sides");
check(coverRect(0, 0), null, "no pane size, no cover rect");
s.cleanup();

process.exit(failed ? 1 : 0);
