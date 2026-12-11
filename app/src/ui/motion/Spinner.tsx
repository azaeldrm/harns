import { useEffect } from "react";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { SvgXml } from "react-native-svg";
import { ICONS } from "../icons.generated";
import { StillMark } from "../still";
import { useTheme } from "../theme";
import { useMotion } from "./useMotion";

/** harns's spinner (spinner-tight: a faint track and a quarter arc) turning in the working colour; under E Ink the still
 * mark, with no animation to run. */
export function Spinner({ size = 15, color }: { size?: number; color?: string }) {
  return useTheme().eink ? <StillMark size={size} color={color} /> : <Turning size={size} color={color} />;
}

function Turning({ size, color }: { size: number; color?: string }) {
  const t = useTheme();
  const animate = useMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (animate) turn.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1);
    else { cancelAnimation(turn); turn.value = 0; }
    return () => cancelAnimation(turn);
  }, [animate, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <Animated.View style={[{ width: size, height: size }, style]} accessibilityLabel="working">
      <SvgXml xml={ICONS["spinner-tight"]} width={size} height={size} color={color ?? t.c.working} />
    </Animated.View>
  );
}
