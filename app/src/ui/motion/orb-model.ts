import * as engine from "@harns/core/orbs/thinking-orbs/engine.es.js";
import { orbLoop } from "@harns/core/model/orb-loop.js";

export type OrbState = "working" | "searching" | "solving" | "connecting" | "weaving" | "listening" | "breathing" | "shaping";
export type OrbLoop = { frames: number; fps: number; size: number; shapes: number[][] };

/** Engine presets exist at 20, 32 and 64 px: agents use 20 (as harns's sheets), Home's large orb 64. */
export const presetFor = (state: OrbState): 20 | 64 => (state === "shaping" ? 64 : 20);

const cache = new Map<string, OrbLoop>();

/** The vector loop for a state, computed once on the JS side and kept (the UI thread only picks frames from it). */
export function loopFor(state: OrbState): OrbLoop {
  const key = `${state}-${presetFor(state)}`;
  let loop = cache.get(key);
  if (!loop) {
    loop = orbLoop(engine, state, presetFor(state)) as OrbLoop;
    cache.set(key, loop);
  }
  return loop;
}

/** A dot's colour: the engine's mirrored paper value as a gray, with its alpha (live-orb.js's formula). */
export function ink(gray: number, alpha: number): string {
  "worklet";
  const g = Math.round(gray * 255);
  return `rgba(${g},${g},${g},${Math.max(0, Math.min(1, alpha))})`;
}

/** One time base for every orb, so orbs side by side move together. */
export const ORB_EPOCH = Date.now();
