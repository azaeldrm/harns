/**
 * An orb of the thinking-orbs engine as a seamless loop of vector frames, the way harns-layout's orb-frames.mjs makes
 * its sprite sheets, but kept as shapes instead of pixels so it can be drawn sharp at any size:
 * - the loop ends where the orb comes back closest to where it began (from 2 to 16 seconds on), or at a known length;
 * - its last second crossfades into its first frame: both frames are kept, with their alphas scaled by (1 - k) and k.
 *
 * Each frame is a flat list of shapes: [kind, ...]: kind 0 = dot [0, x, y, r, gray, alpha], kind 1 = line
 * [1, x1, y1, x2, y2, width, gray, alpha]. gray is the engine's paper value mirrored for a dark theme (0..1).
 */

/** Loop lengths harns's desktop sheets were rendered with (src/shared/orb-clips.js), so motions match exactly. */
export const KNOWN_LOOPS = {
  "breathing-20": 176, "connecting-20": 473, "listening-20": 134, "searching-20": 446,
  "solving-20": 368, "weaving-20": 813, "working-20": 833,
};

const gray = (white) => (1 - white) * 252 / 255;

/** How far apart two frames' dots lie: the farthest any dot of either is from its nearest match in the other. */
export function apart(a, b) {
  const one = (p, q) => {
    let most = 0;
    for (const d of p) {
      let near = Infinity;
      for (const e of q) near = Math.min(near, Math.hypot(d.x - e.x, d.y - e.y) + Math.abs(d.r - e.r) + Math.abs(d.white - e.white));
      most = Math.max(most, near);
    }
    return most;
  };
  return Math.max(one(a, b), one(b, a));
}

/** Flattens one engine frame into shapes, alphas scaled by `k`. */
function shapes(f, k, out) {
  for (const l of f.lines ?? []) out.push(1, l.x1, l.y1, l.x2, l.y2, l.w, gray(l.white), (l.a ?? 1) * k);
  for (const d of f.dots) out.push(0, d.x, d.y, d.r, gray(d.white), (d.a ?? 1) * k);
  return out;
}

/**
 * The loop for `state` at engine preset `size` (20 or 64), at `fps`. `engine` is the vendored module
 * ({ resolvePreset, MODE_FRAMES }). Returns { frames: number, fps, size, shapes: number[][] }.
 */
export function orbLoop(engine, state, size, fps = 60) {
  const { mode, speed, opts } = engine.resolvePreset(state, size);
  const frame = (seconds) => engine.MODE_FRAMES[mode](size, seconds * speed, opts);
  const crossfade = Math.round(fps);
  const start = crossfade / fps;
  let frames = fps === 60 ? KNOWN_LOOPS[`${state}-${size}`] : undefined;
  if (!frames) {
    const first = frame(start).dots;
    const gaps = [];
    for (let n = 2 * fps; n <= 16 * fps; n++) gaps.push([n, apart(first, frame(start + n / fps).dots)]);
    const best = Math.min(...gaps.map(([, g]) => g));
    frames = gaps.find(([, g]) => g <= best + 0.05)[0];
  }
  const all = [];
  for (let n = 0; n < frames; n++) {
    const k = Math.max(0, (n - (frames - crossfade)) / crossfade);
    const out = shapes(frame(start + n / fps), 1 - k, []);
    if (k > 0) shapes(frame(start + (n - frames) / fps), k, out);
    all.push(out);
  }
  return { frames, fps, size, shapes: all };
}

/** The frame a loop is on at time `ms` of one shared clock, so orbs side by side move together. */
export const frameAt = (loop, ms) => Math.floor(ms * loop.fps / 1000) % loop.frames;
