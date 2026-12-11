import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { bobPose, fadePose, introPose } from "./logo-keyframes";
import { useMotion } from "./useMotion";
import { useTheme } from "../theme";

/** The harns logo's panel and its five placements and gradients (harness-logo.svg), back (teal) to front (orange). */
const PANEL = "M0,36 Q0,0 31.2,18 L330.8,191 Q362,209 362,245 L362,523 Q362,559 330.8,541 L31.2,368 Q0,350 0,314 Z";
const VIEW = { x: -77.5, y: -228, side: 811 };
const LAYERS = [
  { at: [294, -204], from: "#5CCFCB", to: "#05B9C5" },
  { at: [220.5, -153], from: "#B2DEC8", to: "#72CABF" },
  { at: [147, -102], from: "#DCDDA9", to: "#C2D8B2" },
  { at: [73.5, -51], from: "#FBD892", to: "#F8C55E" },
  { at: [0, 0], from: "#FFA422", to: "#FDAA2C" },
];

type Props = { size?: number; working?: boolean; intro?: boolean };

/** The animated harns logo: bobbing when idle, fading in and out while agents work; still with reduced motion.
 * `intro` starts the bob from rest, panels joining back to front, so it can take over from the still splash.
 * Under E Ink: the panels outlined in black, with no clock. */
export function Logo(props: Props) {
  return useTheme().eink ? <Outline {...props} /> : <Moving {...props} />;
}

function Outline({ size = 26, working = false }: Props) {
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={working ? "harns, agents working" : "harns"}>
      <Svg width={size} height={size} viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.side} ${VIEW.side}`}>
        {LAYERS.map((layer, i) => <Path key={i} d={PANEL} fill="#ffffff" stroke="#000000" strokeWidth={36} transform={`translate(${layer.at[0]},${layer.at[1]})`} />)}
      </Svg>
    </View>
  );
}

function Moving({ size = 26, working = false, intro = false }: Props) {
  const animate = useMotion();
  const clock = useSharedValue(0);
  useFrameCallback((f) => { clock.value = f.timeSinceFirstFrame; }, animate);
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={working ? "harns, agents working" : "harns"}>
      {LAYERS.map((layer, i) => (
        <Layer key={i} i={i} size={size} layer={layer} clock={clock} working={working} intro={intro} animate={animate} />
      ))}
    </View>
  );
}

function Layer({ i, size, layer, clock, working, intro, animate }: { i: number; size: number; layer: (typeof LAYERS)[number]; clock: SharedValue<number>; working: boolean; intro: boolean; animate: boolean }) {
  const k = size / VIEW.side;
  const style = useAnimatedStyle(() => {
    if (!animate) return { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] };
    const pose = working ? fadePose(clock.value, i) : intro ? introPose(clock.value, i) : bobPose(clock.value, i);
    return { opacity: pose.opacity, transform: [{ translateX: pose.dx * k }, { translateY: pose.dy * k }] };
  }, [working, intro, animate, k]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} testID={`logo-layer-${i}`}>
      <Svg width={size} height={size} viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.side} ${VIEW.side}`}>
        <Defs>
          <LinearGradient id={`g${i}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={layer.from} />
            <Stop offset="1" stopColor={layer.to} />
          </LinearGradient>
        </Defs>
        <Path d={PANEL} fill={`url(#g${i})`} transform={`translate(${layer.at[0]},${layer.at[1]})`} />
      </Svg>
    </Animated.View>
  );
}
