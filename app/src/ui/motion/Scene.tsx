import { useEffect, useMemo } from "react";
import { StyleSheet, Text } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useTheme } from "../theme";
import { sceneArt, type SceneKind } from "./scene-art";
import { useMotion } from "./useMotion";

/** A chat's backdrop: one text layer drifting slowly; livelier behind a new conversation, faint once it has replies. */
export function Scene({ kind, lively = false }: { kind: SceneKind; lively?: boolean }) {
  const t = useTheme();
  const animate = useMotion();
  const art = useMemo(() => sceneArt(kind), [kind]);
  const drift = useSharedValue(0);
  useEffect(() => {
    if (animate) drift.value = withRepeat(withTiming(1, { duration: lively ? 9000 : 18000, easing: Easing.inOut(Easing.ease) }), -1, true);
    else { cancelAnimation(drift); drift.value = 0; }
    return () => cancelAnimation(drift);
  }, [animate, lively, drift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: -10 * drift.value }, { translateY: 16 * drift.value }] }));
  return (
    <Animated.View pointerEvents="none" style={[styles.layer, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text testID={`scene-${kind}`} style={[styles.text, { color: t.c.scene, opacity: lively ? 0.3 : 0.18, fontFamily: t.font.mono }]}>{art}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", top: -40, left: -20, right: -20, bottom: -40 },
  text: { fontSize: 11, lineHeight: 12 },
});
