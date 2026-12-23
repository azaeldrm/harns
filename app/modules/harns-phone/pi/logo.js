/**
 * The harns logo in a terminal: the shapes and colours of app/src/ui/motion/Logo.tsx, two pixels to a character (▀ with a
 * colour above and one below), since every font draws half blocks without gaps.
 */
const PANEL = { width: 362, height: 559 };
const LAYERS = [
  { at: [294, -204], from: "#5CCFCB", to: "#05B9C5" },
  { at: [220.5, -153], from: "#B2DEC8", to: "#72CABF" },
  { at: [147, -102], from: "#DCDDA9", to: "#C2D8B2" },
  { at: [73.5, -51], from: "#FBD892", to: "#F8C55E" },
  { at: [0, 0], from: "#FFA422", to: "#FDAA2C" },
];
const WIDTH = 294 + PANEL.width, TOP = -204, HEIGHT = PANEL.height - TOP;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Whether a point is on a panel: a slab whose top and bottom edges fall as it goes right, its corners rounded. */
function onPanel(x, y) {
  if (x < 0 || x > PANEL.width) return false;
  const slope = 173 / 299.6, corner = 14 * (Math.max(0, 1 - x / 31) + Math.max(0, 1 - (PANEL.width - x) / 31));
  const top = slope * x + corner, bottom = 350 + slope * x - corner;
  return y >= top && y <= bottom;
}

/** The colour at a point of the logo, the front panel first; null outside it. */
function colourAt(x, y) {
  for (const { at, from, to } of [...LAYERS].reverse()) {
    const px = x - at[0], py = y - at[1];
    if (!onPanel(px, py)) continue;
    const share = Math.min(1, Math.max(0, (px / PANEL.width + py / PANEL.height) / 2)), a = rgb(from), b = rgb(to);
    return a.map((v, i) => Math.round(v + (b[i] - v) * share));
  }
  return null;
}

/** The logo `columns` wide, as lines of that many characters. */
export function logo(columns) {
  const size = WIDTH / columns, rows = Math.ceil(HEIGHT / size / 2);
  const pixel = (c, r) => colourAt((c + 0.5) * size, TOP + (r + 0.5) * size);
  const ink = (kind, [r, g, b]) => `\x1b[${kind};2;${r};${g};${b}m`;
  return Array.from({ length: rows }, (_, row) => {
    let line = "";
    for (let c = 0; c < columns; c++) {
      const up = pixel(c, row * 2), down = pixel(c, row * 2 + 1);
      line += up && down ? `${ink(38, up)}${ink(48, down)}▀\x1b[0m` : up ? `${ink(38, up)}▀\x1b[0m` : down ? `${ink(38, down)}▄\x1b[0m` : " ";
    }
    return line;
  });
}
