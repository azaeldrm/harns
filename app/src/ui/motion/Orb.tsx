import { Canvas, Picture, Skia, createPicture, type SkPicture } from "@shopify/react-native-skia";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { makeMutable, useDerivedValue } from "react-native-reanimated";
import { ORB_EPOCH, ink, loopFor, type OrbLoop, type OrbState } from "./orb-model";
import { useMotion } from "./useMotion";

/** One frame of a loop as a recorded Skia picture (dots and lines), at `scale`. */
function record(shape: number[], scale: number): SkPicture {
  return createPicture((canvas) => {
    canvas.scale(scale, scale);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    for (let i = 0; i < shape.length;) {
      if (shape[i] === 0) {
        paint.setColor(Skia.Color(ink(shape[i + 4], shape[i + 5])));
        canvas.drawCircle(shape[i + 1], shape[i + 2], shape[i + 3], paint);
        i += 6;
      } else {
        paint.setColor(Skia.Color(ink(shape[i + 6], shape[i + 7])));
        paint.setStrokeWidth(shape[i + 5]);
        canvas.drawLine(shape[i + 1], shape[i + 2], shape[i + 3], shape[i + 4], paint);
        i += 8;
      }
    }
  });
}

/**
 * Every frame of a state's loop at one size, recorded once and shared by every orb showing it: a tree of 30 agents
 * then picks frames from a few cached sets instead of recording 30 pictures every frame (which made the phone sluggish).
 */
const frames = new Map<string, SkPicture[]>();
function framesFor(state: OrbState, loop: OrbLoop, size: number): SkPicture[] {
  const key = `${state}@${size}`;
  let set = frames.get(key);
  if (!set) {
    set = loop.shapes.map((s) => record(s, size / loop.size));
    frames.set(key, set);
  }
  return set;
}

/**
 * A harns orb: the thinking-orbs engine's loop as vector dots (and lines), drawn with Skia. Frames are recorded once per
 * state and size; each frame the UI thread only picks the picture for the shared clock. Idle and done agents breathe,
 * as the desktop's do; an orb with animations off shows one frame and runs no clock.
 */
export const Orb = memo(function Orb({ state, size = 22 }: { state: OrbState; size?: number }) {
  const animate = useMotion();
  const loop = useMemo(() => loopFor(state), [state]);
  const pictures = useMemo(() => framesFor(state, loop, size), [state, loop, size]);
  return animate && pictures.length > 1
    ? <Live pictures={pictures} fps={loop.fps} size={size} state={state} />
    : <Canvas style={{ width: size, height: size }} accessibilityLabel={`orb ${state}`}><Picture picture={pictures[0]} /></Canvas>;
});

/**
 * One clock for every orb: milliseconds since ORB_EPOCH, stepped TICK_MS at a time from one timer while any orb is
 * live. Orbs redraw only when it steps (30 times a second), not on every display frame (120 on the S24), and side by
 * side they move together.
 */
const TICK_MS = 33;
const orbNow = makeMutable(0);
let live = 0;
let timer: ReturnType<typeof setInterval> | null = null;
/** The lists scrolling now: the clock steps only while there are none. */
const scrolling = new Set<object>();
const step = () => { if (!scrolling.size) orbNow.value = Date.now() - ORB_EPOCH; };
function useOrbClock() {
  useEffect(() => {
    if (live++ === 0) timer = setInterval(step, TICK_MS);
    return () => { if (--live === 0 && timer) { clearInterval(timer); timer = null; } };
  }, []);
  return orbNow;
}

/** A drag ends; the fling that may follow starts within this long, or the list has stopped. */
const SETTLE_MS = 150;

/**
 * A list's scroll handlers that hold every orb still while it's dragged or flung, and let them move again once it stops.
 * Spread them on the ScrollView.
 */
export function useOrbsHeldWhileScrolling() {
  const [me] = useState<object>(() => ({}));
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  // a list that goes while scrolling doesn't keep the orbs held
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); scrolling.delete(me); }, [me]);
  return useMemo(() => {
    const clear = () => { if (settle.current) { clearTimeout(settle.current); settle.current = null; } };
    const hold = () => { clear(); scrolling.add(me); };
    const release = () => { clear(); scrolling.delete(me); };
    return {
      onScrollBeginDrag: hold,
      onMomentumScrollBegin: hold,
      onScrollEndDrag: () => { clear(); settle.current = setTimeout(release, SETTLE_MS); },
      onMomentumScrollEnd: release,
    };
  }, [me]);
}

/** Whether the orb clock is held by a list scrolling (tests). */
export const orbsHeld = () => scrolling.size > 0;

function Live({ pictures, fps, size, state }: { pictures: SkPicture[]; fps: number; size: number; state: OrbState }) {
  const now = useOrbClock();
  const picture = useDerivedValue(() => pictures[Math.floor((now.value * fps) / 1000) % pictures.length], [pictures, fps]);
  return (
    <Canvas style={{ width: size, height: size }} accessibilityLabel={`orb ${state}`}>
      <Picture picture={picture} />
    </Canvas>
  );
}
