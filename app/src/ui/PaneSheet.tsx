import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useMotion } from "@/ui/motion/useMotion";
import { FLAT } from "@/ui/still";
import { useTheme } from "@/ui/theme";

/** Max width of a middle-pane detail panel (dp), keeping lines compact and readable on wide tablets. */
export const PANEL_MAX_WIDTH = 520;
/** Share of panel height (capped at CLOSE_MAX) or downward flick (px/s) needed to swipe the panel away. */
export const CLOSE_AT = 1 / 3;
export const CLOSE_MAX = 140;
export const FLICK = 500;
const SETTLE_MS = 200;
const ENTER_OFFSET = 320;
const DEFAULT_HEIGHT = 400;

/** Where a released downward drag settles: closed past the threshold or on a downward flick, kept on an upward flick. */
export function settlesClosed(y: number, height: number, velocityY: number): boolean {
  "worklet";
  if (velocityY > FLICK) return true;
  if (velocityY < -FLICK) return false;
  const threshold = Math.min(Math.max(height, 120) * CLOSE_AT, CLOSE_MAX);
  return y > threshold;
}

/**
 * Scroll offset reporter provided by `PaneSheet` to its inner `ScrollView` so swiping down on the body only drags the
 * panel when the scroll view is at the top. Non-null also tells a sheet it is rendered inside a tablet pane panel.
 */
export const PaneSheetScroll = createContext<((y: number) => void) | null>(null);
/** Lets a reorderable list inside `PaneSheet` pause body swipe-to-dismiss while a row is being dragged. */
export const PaneSheetDrag = createContext<((dragging: boolean) => void) | null>(null);

export type PaneSheetProps = {
  /** Identifies the shown target: swapping resets scroll/drag state in place without re-entering from the bottom. */
  contentKey: string;
  /** Accessible name for the dismiss scrim (`Close <label>`). */
  label: string;
  /** Called once dismissed by scrim tap or downward swipe. */
  onClose: () => void;
  children: ReactNode;
};

/**
 * A bottom panel confined to a tablet's middle (chat) pane. Implemented as an in-pane overlay rather than a native
 * `formSheet` or `Modal` so Android does not cover or capture touches over the sibling list and stats panes, allowing
 * them to stay visible and interactive (including long-pressing another machine or agent to swap the panel).
 * Under E Ink or Android's reduced-motion setting, it appears and closes immediately without animation.
 */
export function PaneSheet(props: PaneSheetProps) {
  return useMotion() ? <SlidingPaneSheet {...props} /> : <StillPaneSheet {...props} />;
}

function StillPaneSheet({ contentKey, label, onClose, children }: PaneSheetProps) {
  const t = useTheme();
  const [atTop, setAtTop] = useState(true);
  const [dragging, setDragging] = useState(false);
  const height = useRef(DEFAULT_HEIGHT);
  useEffect(() => { setAtTop(true); setDragging(false); }, [contentKey]);
  const onScrollOffset = useCallback((offsetY: number) => { setAtTop(offsetY <= 2); }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) height.current = h;
  }, []);
  // each property written out: the worklets plugin refuses a spread here
  const handlePan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-18, 18],
    runOnJS: true,
    onDeactivate: (e) => {
      if (!e.canceled && settlesClosed(Math.max(0, e.translationY), height.current, e.velocityY)) onClose();
    },
  });
  const bodyPan = usePanGesture({
    enabled: atTop && !dragging,
    activeOffsetY: 12,
    failOffsetY: -10,
    failOffsetX: [-18, 18],
    runOnJS: true,
    onDeactivate: (e) => {
      if (!e.canceled && settlesClosed(Math.max(0, e.translationY), height.current, e.velocityY)) onClose();
    },
  });
  return (
    <View testID="pane-sheet-overlay" style={[StyleSheet.absoluteFill, styles.overlay]}>
      <Pressable
        testID="pane-sheet-scrim"
        style={[StyleSheet.absoluteFill, !t.eink && styles.scrim]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={`Close ${label}`}
      />
      <View
        testID="pane-sheet"
        onLayout={onLayout}
        style={[styles.panel, { backgroundColor: t.c.raised, borderColor: t.c.border }, t.eink ? styles.einkPanel : styles.raisedPanel]}
      >
        <GestureDetector gesture={handlePan}>
          <View testID="pane-sheet-handle" style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: t.c.border }]} />
          </View>
        </GestureDetector>
        <GestureDetector gesture={bodyPan}>
          <View testID="pane-sheet-body" style={styles.body}>
            <PaneSheetScroll.Provider value={onScrollOffset}>
              <PaneSheetDrag.Provider value={setDragging}>{children}</PaneSheetDrag.Provider>
            </PaneSheetScroll.Provider>
          </View>
        </GestureDetector>
      </View>
    </View>
  );
}

function SlidingPaneSheet({ contentKey, label, onClose, children }: PaneSheetProps) {
  const t = useTheme();
  const [atTop, setAtTop] = useState(true);
  const [dragging, setDragging] = useState(false);
  const height = useSharedValue(DEFAULT_HEIGHT);
  const y = useSharedValue(ENTER_OFFSET);
  const scrim = useSharedValue(0);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const finishClose = useCallback(() => {
    closing.current = false;
    onCloseRef.current();
  }, []);

  const dismiss = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const target = Math.max(height.value, ENTER_OFFSET);
    scrim.value = withTiming(0, { duration: SETTLE_MS });
    y.value = withTiming(target, { duration: SETTLE_MS }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
  }, [finishClose, height, scrim, y]);

  // Rise from the bottom on mount; if swapped while a close animation is in flight, bring it back to rest cleanly.
  useEffect(() => {
    closing.current = false;
    setAtTop(true);
    setDragging(false);
    cancelAnimation(y);
    cancelAnimation(scrim);
    y.value = withTiming(0, { duration: SETTLE_MS });
    scrim.value = withTiming(1, { duration: SETTLE_MS });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  const onScrollOffset = useCallback((offsetY: number) => { setAtTop(offsetY <= 2); }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) height.value = h;
  }, [height]);

  const handlePan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-18, 18],
    onActivate: () => {
      "worklet";
      cancelAnimation(y);
      cancelAnimation(scrim);
    },
    onUpdate: (e) => {
      "worklet";
      const dy = Math.max(0, e.translationY);
      y.value = dy;
      scrim.value = Math.max(0, 1 - dy / Math.max(height.value, 1));
    },
    onDeactivate: (e) => {
      "worklet";
      const h = Math.max(height.value, ENTER_OFFSET);
      const dy = Math.max(0, e.translationY);
      if (!e.canceled && settlesClosed(dy, h, e.velocityY)) {
        scrim.value = withTiming(0, { duration: SETTLE_MS });
        y.value = withTiming(h, { duration: SETTLE_MS }, (finished) => {
          if (finished) runOnJS(finishClose)();
        });
      } else {
        scrim.value = withTiming(1, { duration: SETTLE_MS });
        y.value = withTiming(0, { duration: SETTLE_MS });
      }
    },
  });

  const bodyPan = usePanGesture({
    enabled: atTop && !dragging,
    activeOffsetY: 12,
    failOffsetY: -10,
    failOffsetX: [-18, 18],
    onActivate: () => {
      "worklet";
      cancelAnimation(y);
      cancelAnimation(scrim);
    },
    onUpdate: (e) => {
      "worklet";
      const dy = Math.max(0, e.translationY);
      y.value = dy;
      scrim.value = Math.max(0, 1 - dy / Math.max(height.value, 1));
    },
    onDeactivate: (e) => {
      "worklet";
      const h = Math.max(height.value, ENTER_OFFSET);
      const dy = Math.max(0, e.translationY);
      if (!e.canceled && settlesClosed(dy, h, e.velocityY)) {
        scrim.value = withTiming(0, { duration: SETTLE_MS });
        y.value = withTiming(h, { duration: SETTLE_MS }, (finished) => {
          if (finished) runOnJS(finishClose)();
        });
      } else {
        scrim.value = withTiming(1, { duration: SETTLE_MS });
        y.value = withTiming(0, { duration: SETTLE_MS });
      }
    },
  });

  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));

  return (
    <View testID="pane-sheet-overlay" style={[StyleSheet.absoluteFill, styles.overlay]}>
      <Animated.View style={[StyleSheet.absoluteFill, !t.eink && styles.scrim, scrimStyle]}>
        <Pressable
          testID="pane-sheet-scrim"
          style={styles.fill}
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel={`Close ${label}`}
        />
      </Animated.View>
      <Animated.View
        testID="pane-sheet"
        onLayout={onLayout}
        style={[
          styles.panel,
          { backgroundColor: t.c.raised, borderColor: t.c.border },
          t.eink ? styles.einkPanel : styles.raisedPanel,
          panelStyle,
        ]}
      >
        <GestureDetector gesture={handlePan}>
          <View testID="pane-sheet-handle" style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: t.c.border }]} />
          </View>
        </GestureDetector>
        <GestureDetector gesture={bodyPan}>
          <View testID="pane-sheet-body" style={styles.body}>
            <PaneSheetScroll.Provider value={onScrollOffset}>
              <PaneSheetDrag.Provider value={setDragging}>{children}</PaneSheetDrag.Provider>
            </PaneSheetScroll.Provider>
          </View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    justifyContent: "flex-end",
    alignItems: "center",
    overflow: "hidden",
  },
  fill: { flex: 1 },
  scrim: { backgroundColor: "rgba(0,0,0,0.45)" },
  panel: {
    width: "100%",
    maxWidth: PANEL_MAX_WIDTH,
    maxHeight: "86%",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: "hidden",
  },
  raisedPanel: { elevation: 8 },
  einkPanel: { ...FLAT, borderWidth: 2, borderBottomWidth: 0 },
  handleWrap: { alignItems: "center", paddingTop: 10, paddingBottom: 8 },
  handle: { width: 36, height: 4, borderRadius: 4 },
  body: { flexShrink: 1 },
});
