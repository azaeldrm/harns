import { useEffect, useMemo } from "react";
import { StyleSheet } from "react-native";
import { Text } from "@/ui/Text";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useTheme } from "../theme";
import { sceneArt, type SceneKind } from "./scene-art";
import { useMotion } from "./useMotion";

/** A scene drawn small and still for Settings' cards: the whole picture fits the card (the mockup's 6 px previews). */
function ScenePreview({ kind }: { kind: SceneKind }) {
  const t = useTheme();
  const art = useMemo(() => sceneArt(kind, 34, 10, 3), [kind]);
  return (
    <Text testID={`scene-preview-${kind}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.preview, { color: t.c.scene, opacity: 0.55, fontFamily: t.font.mono }]}>{art}</Text>
  );
}

/** A chat's backdrop: one text layer drifting slowly; livelier behind a new conversation, faint once it has replies. */
export function Scene({ kind, lively = false, preview = false }: { kind: SceneKind; lively?: boolean; preview?: boolean }) {
  if (preview) return <ScenePreview kind={kind} />;
  return <SceneBackdrop kind={kind} lively={lively} />;
}

function SceneBackdrop({ kind, lively }: { kind: SceneKind; lively: boolean }) {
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
  preview: { fontSize: 5, lineHeight: 5.2, padding: 2 },
});
