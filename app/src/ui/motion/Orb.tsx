import { Canvas, Picture, Skia, createPicture, useClock } from "@shopify/react-native-skia";
import { useEffect, useMemo } from "react";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { ORB_EPOCH, ink, loopFor, type OrbState } from "./orb-model";
import { useMotion } from "./useMotion";

/**
 * A harns orb: the thinking-orbs engine's loop as vector dots (and lines), drawn with Skia. The loop is computed once
 * on the JS side; each frame the UI thread only picks the frame for the shared clock and records it as a picture.
 */
export function Orb({ state, size = 22 }: { state: OrbState; size?: number }) {
  const animate = useMotion();
  const loop = useMemo(() => loopFor(state), [state]);
  // The frames live on the UI thread; a new state brings a new loop, so they're replaced with it (the worklet below also
  // indexes by the frames it has, never by a count from another loop).
  const shapes = useSharedValue(loop.shapes);
  useEffect(() => { shapes.value = loop.shapes; }, [loop, shapes]);
  const fps = loop.fps, scale = size / loop.size;
  const clock = useClock();
  const picture = useDerivedValue(() => {
    const now = animate ? clock.value * 0 + Date.now() : ORB_EPOCH; // read the clock so this re-runs every frame
    const all = shapes.value;
    const s = all[Math.floor(((now - ORB_EPOCH) * fps) / 1000) % Math.max(1, all.length)];
    return createPicture((canvas) => {
      if (!s) return;
      canvas.scale(scale, scale);
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      for (let i = 0; i < s.length;) {
        if (s[i] === 0) {
          paint.setColor(Skia.Color(ink(s[i + 4], s[i + 5])));
          canvas.drawCircle(s[i + 1], s[i + 2], s[i + 3], paint);
          i += 6;
        } else {
          paint.setColor(Skia.Color(ink(s[i + 6], s[i + 7])));
          paint.setStrokeWidth(s[i + 5]);
          canvas.drawLine(s[i + 1], s[i + 2], s[i + 3], s[i + 4], paint);
          i += 8;
        }
      }
    });
  }, [animate, fps, scale]);
  return (
    <Canvas style={{ width: size, height: size }} accessibilityLabel={`orb ${state}`}>
      <Picture picture={picture} />
    </Canvas>
  );
}
