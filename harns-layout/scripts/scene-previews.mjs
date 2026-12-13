import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { SCENES } from "./backdrop/scenes/index.js";
import { Palette } from "./backdrop/palette.js";
import { frameRuns } from "./backdrop/runs.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

const WIDTH = 468, HEIGHT = 272, CELL = 13, SECONDS = 5, FPS = 30;
const DIM = 0.7;

/** The theme's palette, but each colour is the tint itself with the opacity as alpha (#rrggbbaa). */
class TintPalette extends Palette {
  mix(r, g, b, a = 1) {
    const byte = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return `#${byte(r)}${byte(g)}${byte(b)}${byte(Math.round(Math.max(0, Math.min(1, a)) * 31) * 255 / 31)}`;
  }
}

const SEEDS = { sharks: 111 };

let seed = 7;
Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

if (process.argv[2] === "--frames") {
  const [id, width, height, cw, ch, count, fps] = process.argv.slice(3);
  const entry = SCENES.find(scene => scene.id === id);
  if (!entry) throw new Error(`Unknown scene ${id}`);
  seed = SEEDS[id] ?? 7;
  const scene = entry.make();
  scene.resize(+width, +height, +cw, +ch);
  scene.setDim(DIM);
  const pal = new TintPalette({ foreground: "#dededb", accent: "#e9aa35", done: "#10a7a7" });
  for (let i = 0; i < 5 * FPS; i++) scene.frame(1 / FPS, pal);
  for (let i = 0; i < +count; i++) {
    const steps = Math.floor((i + 1) * FPS / fps) - Math.floor(i * FPS / fps);
    for (let step = 0; step < steps; step++) scene.frame(1 / FPS, pal);
    console.log(JSON.stringify(frameRuns(scene.grid)));
  }
} else {
  const previews = {};
  for (const s of SCENES) {
    seed = SEEDS[s.id] ?? 7;
    const scene = s.make();
    scene.resize(WIDTH, HEIGHT, CELL * 0.6, Math.round(CELL * 1.3));
    scene.setDim(DIM);
    const pal = new TintPalette({ background: "#000000", foreground: "#dededb", accent: "#e9aa35", done: "#10a7a7" });
    for (let i = 0; i < SECONDS * FPS; i++) scene.frame(1 / FPS, pal);
    const { cols, rows } = scene.grid;
    previews[s.id] = { cols, rows, runs: frameRuns(scene.grid).map(row => row.map(u => [u.col, u.text, u.fg ?? null, u.bg ?? null])) };
  }

  const out = join(REPO, "src/harns-settings/scene-previews.js");
  const body = `export const SCENE_PREVIEWS = ${JSON.stringify(previews)};\r\n`;
  writeFileSync(out, body);
  console.log(`Wrote ${out}: ${Object.keys(previews).join(", ")} (${Math.round(body.length / 1024)} KB)`);
}
