// Renders harns's app icons (assets/*.png) from the logo (harness-logo.svg).
// Needs @resvg/resvg-js (not a dependency): npm i --no-save @resvg/resvg-js@2.6.2 && node scripts/make-icons.mjs assets
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
const out = process.argv[2];
const PANEL = "M0,36 Q0,0 31.2,18 L330.8,191 Q362,209 362,245 L362,523 Q362,559 330.8,541 L31.2,368 Q0,350 0,314 Z";
const LAYERS = [[294,-204,"#5CCFCB","#05B9C5"],[220.5,-153,"#B2DEC8","#72CABF"],[147,-102,"#DCDDA9","#C2D8B2"],[73.5,-51,"#FBD892","#F8C55E"],[0,0,"#FFA422","#FDAA2C"]];
const MONO = [0.35, 0.5, 0.65, 0.8, 1];
// the logo's own box: x 0..656, y -204..559 (763 tall); centre (328, 177.5)
function svg({ size, height, bg, mono }) {
  const k = (size * height) / 763;
  const tx = size / 2 - 328 * k, ty = size / 2 - 177.5 * k;
  const defs = LAYERS.map(([, , a, b], i) => `<linearGradient id="g${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("");
  const panels = LAYERS.map(([x, y], i) => `<path d="${PANEL}" transform="translate(${x},${y})" ${mono ? `fill="#fff" fill-opacity="${MONO[i]}"` : `fill="url(#g${i})"`}/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs>${defs}</defs>${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ""}<g transform="translate(${tx},${ty}) scale(${k})">${panels}</g></svg>`;
}
const BG = "#080a0b";
const files = {
  "icon.png": { size: 1024, height: 0.62, bg: BG },
  "android-icon-foreground.png": { size: 1024, height: 0.46 },
  "android-icon-background.png": { size: 1024, height: 0, bg: BG },
  "android-icon-monochrome.png": { size: 1024, height: 0.46, mono: true },
  "splash-icon.png": { size: 1024, height: 0.94 },
  "favicon.png": { size: 48, height: 0.8, bg: BG },
  "notification-icon.png": { size: 96, height: 0.83, mono: true },
};
for (const [name, o] of Object.entries(files)) {
  const s = o.height ? svg(o) : `<svg xmlns="http://www.w3.org/2000/svg" width="${o.size}" height="${o.size}"><rect width="100%" height="100%" fill="${o.bg}"/></svg>`;
  writeFileSync(`${out}/${name}`, new Resvg(s).render().asPng());
}
