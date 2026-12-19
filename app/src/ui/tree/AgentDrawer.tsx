import { router } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useMachines, useTerminals, useUi } from "@/stores";
import type { Machine } from "@/stores/machines";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { useTopInset } from "@/ui/insets";
import { FLAT } from "@/ui/still";
import { MachineSection, TreeOpen } from "./MachineTree";
import { TreeScrollView } from "./TreeScrollView";
import { useBranches } from "./branches";

/** How far a drag must go (a share of the drawer) or how fast a flick (px/s) to open or close it. */
export const OPEN_AT = 1 / 3, FLICK = 500;
const SETTLE_MS = 220;

/** Where a released drag settles: open past a third, or on a flick that way. */
export function settlesOpen(x: number, width: number, velocityX: number): boolean {
  "worklet";
  if (velocityX > FLICK) return true;
  if (velocityX < -FLICK) return false;
  return x > width * OPEN_AT;
}

type DrawerProps = { children: ReactNode; enabled?: boolean };

/**
 * A conversation's agent drawer: a clearly sideways drag to the right anywhere on it (not only at the edge, which
 * Android keeps for Back) slides the machine tree in over it, as on the home screen. Tapping an agent swaps to its
 * conversation; Back, tapping the chat or dragging left closes it. Off in the terminal, whose drags select text.
 * Under E Ink it doesn't follow the finger: the same drag opens or closes it when released, with no scrim.
 */
export function AgentDrawer(props: DrawerProps) {
  return useTheme().eink ? <StillDrawer {...props} /> : <SlidingDrawer {...props} />;
}

function useDrawerWidth() {
  const { width: screen } = useWindowDimensions();
  return Math.min(screen * 0.86, 400);
}
/** The drag that moves it: sideways only, to the right while closed, either way while open. */
const activeX = (open: boolean): number | [number, number] => (open ? [-18, 18] : 18);
const FAIL_Y: [number, number] = [-14, 14];

/** Back closes an open drawer rather than leaving the chat. */
function useBackCloses(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { close(); return true; });
    return () => sub.remove();
  }, [open, close]);
}

function StillDrawer({ children, enabled = true }: DrawerProps) {
  const t = useTheme();
  const top = useTopInset();
  const W = useDrawerWidth();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  // each property written out: the worklets plugin refuses a spread here
  const pan = usePanGesture({
    enabled,
    activeOffsetX: activeX(open),
    failOffsetY: FAIL_Y,
    runOnJS: true,
    onDeactivate: (e) => setOpen((was) => settlesOpen(Math.max(0, Math.min(W, (was ? W : 0) + e.translationX)), W, e.velocityX)),
  });
  useBackCloses(open, close);
  return (
    <GestureDetector gesture={pan}>
      <View style={styles.fill}>
        {children}
        {open && (
          <>
            <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close agents" />
            <View style={[styles.panel, styles.edge, FLAT, { width: W, paddingTop: top, backgroundColor: t.c.background, borderRightColor: t.c.border }]} accessibilityLabel="Agents">
              <Agents close={close} />
            </View>
          </>
        )}
      </View>
    </GestureDetector>
  );
}

/** The drawer's page: the machine tree, whose agents swap the conversation. */
function Agents({ close }: { close: () => void }) {
  const swap = useCallback((m: Machine, address: string) => {
    useUi.getState().select(`${m.id}/${address}`);
    close();
    router.replace({ pathname: "/agent/[machine]/[address]", params: { machine: m.id, address } });
  }, [close]);
  return <TreeOpen.Provider value={swap}><DrawerTree onNew={() => { close(); router.push("/new"); }} /></TreeOpen.Provider>;
}

function SlidingDrawer({ children, enabled = true }: DrawerProps) {
  const t = useTheme();
  const top = useTopInset();
  const W = useDrawerWidth();
  const x = useSharedValue(0), start = useSharedValue(0);
  const [shown, setShown] = useState(false); // mounted while open or being dragged, so the chat doesn't carry the tree
  const [open, setOpen] = useState(false);

  const settled = useCallback((isOpen: boolean) => { setOpen(isOpen); if (!isOpen) setShown(false); }, []);
  const settle = useCallback((to: boolean) => {
    x.value = withTiming(to ? W : 0, { duration: SETTLE_MS }, (finished) => { if (finished) runOnJS(settled)(to); });
  }, [W, settled, x]);

  const pan = usePanGesture({
    enabled,
    activeOffsetX: activeX(open),
    failOffsetY: FAIL_Y,
    onBegin: () => { "worklet"; start.value = x.value; },
    onActivate: () => { "worklet"; runOnJS(setShown)(true); },
    onUpdate: (e) => { "worklet"; x.value = Math.max(0, Math.min(W, start.value + e.translationX)); },
    onDeactivate: (e) => {
      "worklet";
      const to = settlesOpen(x.value, W, e.velocityX);
      x.value = withTiming(to ? W : 0, { duration: SETTLE_MS }, (finished) => { if (finished) runOnJS(settled)(to); });
    },
  });

  const close = useCallback(() => settle(false), [settle]);
  useBackCloses(open, close);

  const panel = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - W }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: (x.value / W) * 0.55 }));
  return (
    <GestureDetector gesture={pan}>
      <View style={styles.fill}>
        {children}
        {shown && (
          <>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }, scrim]} pointerEvents={open ? "auto" : "none"}>
              <Pressable style={styles.fill} onPress={close} accessibilityLabel="Close agents" />
            </Animated.View>
            <Animated.View style={[styles.panel, { width: W, paddingTop: top, backgroundColor: t.c.background, borderRightColor: t.c.border }, panel]} accessibilityLabel="Agents">
              <Agents close={close} />
            </Animated.View>
          </>
        )}
      </View>
    </GestureDetector>
  );
}

function DrawerTree({ onNew }: { onNew: () => void }) {
  const t = useTheme();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const branches = useBranches();
  return (
    <>
      <View style={styles.bar}>
        <Text style={{ flex: 1, color: t.c.foreground, fontSize: 18, fontWeight: "600" }}>Agents</Text>
        <Pressable accessibilityLabel="New agent" onPress={onNew} style={styles.ib}><Icon name="plus" size={22} color={t.c.foreground} /></Pressable>
      </View>
      <TreeScrollView contentContainerStyle={{ paddingBottom: 20 }} accessibilityLabel="Agent list">
        {machines.map((m) => <MachineSection key={m.id} machine={m} state={states[m.id]} terminals={byMachine[m.id]} branches={branches[m.id]} />)}
      </TreeScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0, borderRightWidth: 1, elevation: 12 },
  edge: { borderRightWidth: 2 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
