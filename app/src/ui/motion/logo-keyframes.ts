/**
 * harns-chrome's logo animations as functions of time, so the UI thread can evaluate them each frame (worklets).
 * The desktop logo moves the same way (harns-layout/src/shared/live-logo.js). Panels l4 (teal, back) … l0 (orange, front).
 */

export type Pose = { dx: number; dy: number; opacity: number };

/** Bob: each panel rises 18 units and back, 3 s, ease-in-out; panels 0.2 s apart (delays -1.0 … -0.2 s). */
export const BOB = { period: 3000, delays: [-1000, -800, -600, -400, -200] };
/** Fade: 2.35 s cycle, panels staggered 0.08 s back to front (delays 0 … 0.32 s). */
export const FADE = { period: 2350, delays: [0, 80, 160, 240, 320] };

/** A CSS cubic-bezier(x1, y1, x2, y2) timing function at progress `x` (0..1), solved by bisection: plain math, so it
 * runs as a worklet on the UI thread exactly as in tests. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  "worklet";
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let lo = 0, hi = 1, t = x;
  for (let k = 0; k < 24; k++) {
    t = (lo + hi) / 2;
    if (at(x1, x2, t) < x) lo = t; else hi = t;
  }
  return at(y1, y2, t);
}
const easeInOut = (x: number) => { "worklet"; return cubicBezier(0.42, 0, 0.58, 1, x); };
const fadeIn = (x: number) => { "worklet"; return cubicBezier(0.2, 0.8, 0.2, 1, x); };
const fadeOut = (x: number) => { "worklet"; return cubicBezier(0.8, 0, 0.8, 0.2, x); };

/** Panel `i` (0 = back/teal … 4 = front/orange) at time `ms` of the bob. */
export function bobPose(ms: number, i: number): Pose {
  "worklet";
  const p = (((ms - BOB.delays[i]) % BOB.period) + BOB.period) % BOB.period / BOB.period;
  const half = p < 0.5 ? easeInOut(p * 2) : easeInOut((1 - p) * 2);
  return { dx: 0, dy: -18 * half, opacity: 1 };
}

/** The bob started from rest: every panel flat at 0, then each joins in turn, back (teal) to front, 0.2 s apart. */
export const INTRO_STAGGER = 200;
export function introPose(ms: number, i: number): Pose {
  "worklet";
  return bobPose(Math.max(0, ms - i * INTRO_STAGGER) + BOB.delays[i], i);
}

/** Panel `i` at time `ms` of the fade: in by 19%, held to 54%, out by 73%, then an empty pause. */
export function fadePose(ms: number, i: number): Pose {
  "worklet";
  const local = ms - FADE.delays[i];
  if (local < 0) return { dx: -60, dy: 40, opacity: 0 }; // `both` fill: hold the first keyframe during the delay
  const p = (local % FADE.period) / FADE.period;
  if (p < 0.19) { const e = fadeIn(p / 0.19); return { dx: -60 * (1 - e), dy: 40 * (1 - e), opacity: e }; }
  if (p < 0.54) return { dx: 0, dy: 0, opacity: 1 };
  if (p < 0.73) { const e = fadeOut((p - 0.54) / 0.19); return { dx: -60 * e, dy: 40 * e, opacity: 1 - e }; }
  return { dx: -60, dy: 40, opacity: 0 };
}
