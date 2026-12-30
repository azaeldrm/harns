import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Logo } from "./Logo";
import { useMotion } from "./useMotion";
import { useTheme } from "../theme";

/** The native splash's background and logo width (app.json's expo-splash-screen `backgroundColor` / `imageWidth`). */
export const SPLASH = { background: "#080a0b", logo: 120 };
/** How long the logo plays before the app shows (the first rise of its panels), and the fade out. */
export const SPLASH_MS = 1200;
export const SPLASH_FADE_MS = 300;

/**
 * The launch splash, animated: drawn exactly over Android's still splash (same background, same logo at the same size,
 * centred), it calls `onShown` once laid out so the native one can hide without a seam, then plays the logo's intro and
 * fades out to the app. With reduced motion it fades out straight away. Under E Ink there's no animated one at all: an
 * empty view over the app says when it has been laid out, so the native splash hides.
 *
 * It plays once per launch, in the theme harns opened in: switching themes later (E Ink to Monochrome, say) never
 * plays it again.
 */
export function Splash({ onShown }: { onShown: () => void }) {
  const { eink } = useTheme();
  const [einkAtLaunch] = useState(eink);
  const [done, setDone] = useState(false);
  /** Turning E Ink on while the logo plays ends it for good: it isn't started over when E Ink goes off again. */
  useEffect(() => { if (eink && !einkAtLaunch) setDone(true); }, [eink, einkAtLaunch]);
  if (einkAtLaunch) return eink ? <View testID="splash-still" pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={onShown} /> : null;
  return done || eink ? null : <Playing onShown={onShown} onDone={() => setDone(true)} />;
}

function Playing({ onShown, onDone }: { onShown: () => void; onDone: () => void }) {
  const animate = useMotion();
  const [done, setDone] = useState(false);
  const opacity = useSharedValue(1);
  useEffect(() => {
    const t = setTimeout(() => {
      opacity.value = withTiming(0, { duration: SPLASH_FADE_MS }, (finished) => { if (finished) runOnJS(setDone)(true); });
    }, animate ? SPLASH_MS : 0);
    return () => clearTimeout(t);
  }, [animate, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => { if (done) onDone(); }, [done, onDone]);
  if (done) return null;
  return (
    <Animated.View testID="splash" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wrap, style]} onLayout={onShown}>
      <Logo size={SPLASH.logo} intro />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: SPLASH.background, alignItems: "center", justifyContent: "center" },
});
