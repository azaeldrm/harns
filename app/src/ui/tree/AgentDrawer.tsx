import { router } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useMachines, useTerminals, useUi } from "@/stores";
import type { Machine } from "@/stores/machines";
import { Icon } from "@/ui/Icon";
import { useOrbsHeldWhileScrolling } from "@/ui/motion/Orb";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { useTopInset } from "@/ui/insets";
import { MachineSection, TreeOpen } from "./MachineTree";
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

/**
 * A conversation's agent drawer: a clearly sideways drag to the right anywhere on it (not only at the edge, which
 * Android keeps for Back) slides the machine tree in over it, as on the home screen. Tapping an agent swaps to its
 * conversation; Back, tapping the chat or dragging left closes it. Off in the terminal, whose drags select text.
 */
export function AgentDrawer({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const t = useTheme();
  const top = useTopInset();
  const { width: screen } = useWindowDimensions();
  const W = Math.min(screen * 0.86, 400);
  const x = useSharedValue(0), start = useSharedValue(0);
  const [shown, setShown] = useState(false); // mounted while open or being dragged, so the chat doesn't carry the tree
  const [open, setOpen] = useState(false);

  const settled = useCallback((isOpen: boolean) => { setOpen(isOpen); if (!isOpen) setShown(false); }, []);
  const settle = useCallback((to: boolean) => {
    x.value = withTiming(to ? W : 0, { duration: SETTLE_MS }, (finished) => { if (finished) runOnJS(settled)(to); });
  }, [W, settled, x]);

  const pan = usePanGesture({
    enabled,
    activeOffsetX: open ? [-18, 18] : 18, // closed: only a drag to the right; open: either way
    failOffsetY: [-14, 14],
    onBegin: () => { "worklet"; start.value = x.value; },
    onActivate: () => { "worklet"; runOnJS(setShown)(true); },
    onUpdate: (e) => { "worklet"; x.value = Math.max(0, Math.min(W, start.value + e.translationX)); },
    onDeactivate: (e) => {
      "worklet";
      const to = settlesOpen(x.value, W, e.velocityX);
      x.value = withTiming(to ? W : 0, { duration: SETTLE_MS }, (finished) => { if (finished) runOnJS(settled)(to); });
    },
  });

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { settle(false); return true; });
    return () => sub.remove();
  }, [open, settle]);

  const panel = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - W }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: (x.value / W) * 0.55 }));
  const swap = useCallback((m: Machine, address: string) => {
    useUi.getState().select(`${m.id}/${address}`);
    settle(false);
    router.replace({ pathname: "/agent/[machine]/[address]", params: { machine: m.id, address } });
  }, [settle]);

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.fill}>
        {children}
        {shown && (
          <>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }, scrim]} pointerEvents={open ? "auto" : "none"}>
              <Pressable style={styles.fill} onPress={() => settle(false)} accessibilityLabel="Close agents" />
            </Animated.View>
            <Animated.View style={[styles.panel, { width: W, paddingTop: top, backgroundColor: t.c.background, borderRightColor: t.c.border }, panel]} accessibilityLabel="Agents">
              <TreeOpen.Provider value={swap}><DrawerTree onNew={() => { settle(false); router.push("/new"); }} /></TreeOpen.Provider>
            </Animated.View>
          </>
        )}
      </View>
    </GestureDetector>
  );
}

function DrawerTree({ onNew }: { onNew: () => void }) {
  const t = useTheme();
  const held = useOrbsHeldWhileScrolling();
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
      <ScrollView {...held} contentContainerStyle={{ paddingBottom: 20 }} accessibilityLabel="Agent list">
        {machines.map((m) => <MachineSection key={m.id} machine={m} state={states[m.id]} terminals={byMachine[m.id]} branches={branches[m.id]} />)}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0, borderRightWidth: 1, elevation: 12 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
