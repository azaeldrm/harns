// Exits 0 when two screenshots match below Android's status bar (its clock and icons change on their own), 1 when the
// app's part differs, and prints how many pixels and where. Usage: node app/scripts/same-screen.mjs a.png b.png [top]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { PNG } = createRequire(import.meta.url)("pngjs");
const [fa, fb, topArg] = process.argv.slice(2);
const a = PNG.sync.read(readFileSync(fa)), b = PNG.sync.read(readFileSync(fb));
if (a.width !== b.width || a.height !== b.height) { console.log("different sizes"); process.exit(1); }
const top = Number(topArg ?? Math.round(a.height * 0.035)); // 56 px of 1600
let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
for (let y = top; y < a.height; y++) for (let x = 0; x < a.width; x++) {
  const i = (y * a.width + x) * 4;
  if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 12) {
    n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
}
console.log(n ? `${n} pixels differ in [${x0},${y0}]–[${x1},${y1}]` : "same below the status bar");
process.exit(n ? 1 : 0);
