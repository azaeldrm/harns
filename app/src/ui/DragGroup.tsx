import * as Haptics from "expo-haptics";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { FLAT } from "@/ui/still";
import { useTheme } from "@/ui/theme";
import { DEFAULT_BLOCK_HEIGHT, DRAG_SLOP, HOLD_MS, blockShift, clampDragY, targetSlot } from "@/ui/tree/agent-drag";

/** Scroll controller consumed by `DragGroup` to lock scrolling and auto-scroll near viewport edges while dragging. */
export type DragScrollController = {
  setScrollEnabled(enabled: boolean): void;
  getScrollY(): number;
  measureViewport(): void;
  stepEdgeScroll(absoluteY: number): number | null;
};

export const DragScrollContext = createContext<DragScrollController | null>(null);
export const useDragScroll = () => useContext(DragScrollContext);

export type DragHandle = {
  gesture: ReturnType<typeof usePanGesture>;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (dir: -1 | 1) => void;
};

export type DragGroupProps<T> = {
  items: readonly T[];
  keyOf: (item: T) => string;
  motion: boolean;
  defaultHeight?: number;
  onHoldRelease?: (item: T) => void;
  onDrop: (items: readonly T[], from: number, to: number) => void;
  renderItem: (item: T, drag: DragHandle, index: number) => ReactNode;
};

/**
 * Reorderable vertical stack of variable-height blocks (used for machines, agent groups, and the terminal key bar
 * editor): animated drag with Reanimated when motion is on, or a still variant with zero animations under E Ink and
 * Android's "Remove animations".
 */
export function DragGroup<T>(props: DragGroupProps<T>) {
  return props.motion ? <AnimatedDragGroup {...props} /> : <StillDragGroup {...props} />;
}

function StillDragGroup<T>({ items, keyOf, defaultHeight = DEFAULT_BLOCK_HEIGHT, onHoldRelease, onDrop, renderItem }: DragGroupProps<T>) {
  const scroll = useDragScroll();
  const heightsRef = useRef(new Map<string, number>());
  const [liftedKey, setLiftedKey] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const keyOfRef = useRef(keyOf);
  keyOfRef.current = keyOf;
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const onHoldReleaseRef = useRef(onHoldRelease);
  onHoldReleaseRef.current = onHoldRelease;

  const getHeights = useCallback(
    () => itemsRef.current.map((item) => heightsRef.current.get(keyOfRef.current(item)) ?? defaultHeight),
    [defaultHeight],
  );
  const onDropIndex = useCallback((from: number, to: number) => onDropRef.current(itemsRef.current, from, to), []);
  const handleHoldRelease = useCallback((item: T) => onHoldReleaseRef.current?.(item), []);
  const onBlockLayout = useCallback((key: string, h: number) => {
    if (h > 0) heightsRef.current.set(key, h);
  }, []);

  return (
    <View>
      {items.map((item, index) => {
        const key = keyOf(item);
        return (
          <StillDragBlock
            key={key}
            item={item}
            itemKey={key}
            index={index}
            count={items.length}
            lifted={liftedKey === key}
            scroll={scroll}
            getHeights={getHeights}
            onLiftChange={setLiftedKey}
            onHoldRelease={handleHoldRelease}
            onDrop={onDropIndex}
            onBlockLayout={onBlockLayout}
            renderItem={renderItem}
          />
        );
      })}
    </View>
  );
}

function StillDragBlock<T>({
  item, itemKey, index, count, lifted, scroll, getHeights, onLiftChange, onHoldRelease, onDrop, onBlockLayout, renderItem,
}: {
  item: T;
  itemKey: string;
  index: number;
  count: number;
  lifted: boolean;
  scroll: DragScrollController | null;
  getHeights: () => number[];
  onLiftChange: (key: string | null) => void;
  onHoldRelease: (item: T) => void;
  onDrop: (from: number, to: number) => void;
  onBlockLayout: (key: string, h: number) => void;
  renderItem: (item: T, drag: DragHandle, index: number) => ReactNode;
}) {
  const t = useTheme();
  const dragRef = useRef<{ moved: boolean; lifted: boolean; slot: number; startScrollY: number } | null>(null);
  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    shouldCancelWhenOutside: false,
    runOnJS: true,
    onActivate: () => {
      dragRef.current = { moved: false, lifted: false, slot: index, startScrollY: scroll?.getScrollY() ?? 0 };
      scroll?.setScrollEnabled(false);
    },
    onUpdate: (e) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved && (Math.abs(e.translationY) > DRAG_SLOP || Math.abs(e.translationX) > DRAG_SLOP)) {
        d.moved = true;
        if (count > 1) {
          d.lifted = true;
          onLiftChange(itemKey);
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        }
      }
      if (d.lifted) {
        const rawY = e.translationY + ((scroll?.getScrollY() ?? 0) - d.startScrollY);
        d.slot = targetSlot(getHeights(), index, rawY);
      }
    },
    onDeactivate: (e) => {
      const d = dragRef.current;
      dragRef.current = null;
      scroll?.setScrollEnabled(true);
      if (d?.lifted) onLiftChange(null);
      if (!d || e.canceled) return;
      if (!d.moved) onHoldRelease(item);
      else if (d.lifted && d.slot !== index) onDrop(index, d.slot);
    },
    onFinalize: () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      scroll?.setScrollEnabled(true);
      if (d.lifted) onLiftChange(null);
    },
  });
  const onMove = useCallback((dir: -1 | 1) => onDrop(index, index + dir), [onDrop, index]);
  const drag = useMemo<DragHandle>(
    () => ({ gesture: pan, canMoveUp: index > 0, canMoveDown: index < count - 1, onMove }),
    [pan, index, count, onMove],
  );
  return (
    <View
      onLayout={(e) => onBlockLayout(itemKey, e.nativeEvent.layout.height)}
      style={[
        lifted && (t.eink
          ? [styles.stillLifted, FLAT, { borderColor: t.c.foreground }]
          : { backgroundColor: t.c.raised, borderRadius: 10 }),
      ]}
    >
      {renderItem(item, drag, index)}
    </View>
  );
}

function AnimatedDragGroup<T>({ items, keyOf, defaultHeight = DEFAULT_BLOCK_HEIGHT, onHoldRelease, onDrop, renderItem }: DragGroupProps<T>) {
  const scroll = useDragScroll();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const keyOfRef = useRef(keyOf);
  keyOfRef.current = keyOf;
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const onHoldReleaseRef = useRef(onHoldRelease);
  onHoldReleaseRef.current = onHoldRelease;
  const heightsMap = useRef(new Map<string, number>());
  const activeIndex = useSharedValue(-1);
  const hoverIndex = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const lifted = useSharedValue(0);
  const cancelledMove = useSharedValue(0);
  const scrollDelta = useSharedValue(0);
  const heightsSV = useSharedValue<number[]>(items.map(() => defaultHeight));

  const syncHeights = useCallback(() => {
    heightsSV.value = itemsRef.current.map((item) => heightsMap.current.get(keyOfRef.current(item)) ?? defaultHeight);
  }, [defaultHeight, heightsSV]);

  useEffect(() => { syncHeights(); }, [items, syncHeights]);

  const edgeRef = useRef<{
    timer: ReturnType<typeof setInterval> | null;
    active: number;
    startScrollY: number;
    lastAbsY: number;
    lastTransY: number;
  }>({ timer: null, active: -1, startScrollY: 0, lastAbsY: 0, lastTransY: 0 });

  const stopEdgeScroll = useCallback(() => {
    if (edgeRef.current.timer) {
      clearInterval(edgeRef.current.timer);
      edgeRef.current.timer = null;
    }
  }, []);

  useEffect(() => stopEdgeScroll, [stopEdgeScroll]);

  const applyEdgeStep = useCallback(() => {
    const er = edgeRef.current;
    if (er.active < 0 || !scroll) { stopEdgeScroll(); return false; }
    const nextY = scroll.stepEdgeScroll(er.lastAbsY);
    if (nextY == null) { stopEdgeScroll(); return false; }
    const delta = nextY - er.startScrollY;
    scrollDelta.value = delta;
    const heights = itemsRef.current.map((item) => heightsMap.current.get(keyOfRef.current(item)) ?? defaultHeight);
    const clamped = clampDragY(heights, er.active, er.lastTransY + delta);
    dragY.value = clamped;
    const slot = targetSlot(heights, er.active, clamped);
    if (slot !== hoverIndex.value) hoverIndex.value = slot;
    return true;
  }, [defaultHeight, dragY, hoverIndex, scroll, scrollDelta, stopEdgeScroll]);

  const onHoldStart = useCallback((idx: number) => {
    stopEdgeScroll();
    scroll?.setScrollEnabled(false);
    scroll?.measureViewport();
    edgeRef.current = { timer: null, active: idx, startScrollY: scroll?.getScrollY() ?? 0, lastAbsY: 0, lastTransY: 0 };
  }, [scroll, stopEdgeScroll]);

  const onLift = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, []);

  const onDragMove = useCallback((absY: number, transY: number) => {
    const er = edgeRef.current;
    er.lastAbsY = absY;
    er.lastTransY = transY;
    if (!scroll || er.timer) return;
    if (applyEdgeStep()) {
      er.timer = setInterval(() => { applyEdgeStep(); }, 16);
    }
  }, [applyEdgeStep, scroll]);

  const onDropIndex = useCallback((from: number, to: number) => onDropRef.current(itemsRef.current, from, to), []);

  const onRelease = useCallback((from: number, to: number, wasLifted: boolean, wasCancelledMove: boolean, canceled: boolean) => {
    stopEdgeScroll();
    edgeRef.current.active = -1;
    scroll?.setScrollEnabled(true);
    if (canceled) return;
    const list = itemsRef.current;
    if (!wasLifted && !wasCancelledMove) {
      const item = list[from];
      if (item) onHoldReleaseRef.current?.(item);
    } else if (wasLifted && to !== from) {
      onDropRef.current(list, from, to);
    }
  }, [scroll, stopEdgeScroll]);

  const onAbort = useCallback(() => {
    stopEdgeScroll();
    edgeRef.current.active = -1;
    scroll?.setScrollEnabled(true);
  }, [scroll, stopEdgeScroll]);

  const onBlockLayout = useCallback((key: string, h: number) => {
    if (h <= 0 || heightsMap.current.get(key) === h) return;
    heightsMap.current.set(key, h);
    syncHeights();
  }, [syncHeights]);

  return (
    <View>
      {items.map((item, index) => {
        const key = keyOf(item);
        return (
          <AnimatedDragBlock
            key={key}
            item={item}
            itemKey={key}
            index={index}
            count={items.length}
            defaultHeight={defaultHeight}
            activeIndex={activeIndex}
            hoverIndex={hoverIndex}
            dragY={dragY}
            lifted={lifted}
            cancelledMove={cancelledMove}
            scrollDelta={scrollDelta}
            heightsSV={heightsSV}
            onHoldStart={onHoldStart}
            onLift={onLift}
            onDragMove={onDragMove}
            onRelease={onRelease}
            onAbort={onAbort}
            onDrop={onDropIndex}
            onBlockLayout={onBlockLayout}
            renderItem={renderItem}
          />
        );
      })}
    </View>
  );
}

function AnimatedDragBlock<T>({
  item, itemKey, index, count, defaultHeight,
  activeIndex, hoverIndex, dragY, lifted, cancelledMove, scrollDelta, heightsSV,
  onHoldStart, onLift, onDragMove, onRelease, onAbort, onDrop, onBlockLayout, renderItem,
}: {
  item: T;
  itemKey: string;
  index: number;
  count: number;
  defaultHeight: number;
  activeIndex: SharedValue<number>;
  hoverIndex: SharedValue<number>;
  dragY: SharedValue<number>;
  lifted: SharedValue<number>;
  cancelledMove: SharedValue<number>;
  scrollDelta: SharedValue<number>;
  heightsSV: SharedValue<number[]>;
  onHoldStart: (idx: number) => void;
  onLift: () => void;
  onDragMove: (absY: number, transY: number) => void;
  onRelease: (from: number, to: number, wasLifted: boolean, wasCancelledMove: boolean, canceled: boolean) => void;
  onAbort: () => void;
  onDrop: (from: number, to: number) => void;
  onBlockLayout: (key: string, h: number) => void;
  renderItem: (item: T, drag: DragHandle, index: number) => ReactNode;
}) {
  const t = useTheme();
  const liftedBg = t.c.raised;
  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    shouldCancelWhenOutside: false,
    onActivate: () => {
      "worklet";
      activeIndex.value = index;
      hoverIndex.value = index;
      dragY.value = 0;
      lifted.value = 0;
      cancelledMove.value = 0;
      scrollDelta.value = 0;
      runOnJS(onHoldStart)(index);
    },
    onUpdate: (e) => {
      "worklet";
      if (activeIndex.value !== index) return;
      if (lifted.value === 0 && cancelledMove.value === 0) {
        if (Math.abs(e.translationY) > DRAG_SLOP || Math.abs(e.translationX) > DRAG_SLOP) {
          if (count > 1) {
            lifted.value = 1;
            runOnJS(onLift)();
          } else {
            cancelledMove.value = 1;
          }
        }
      }
      if (lifted.value === 1) {
        const clamped = clampDragY(heightsSV.value, index, e.translationY + scrollDelta.value);
        dragY.value = clamped;
        const slot = targetSlot(heightsSV.value, index, clamped);
        if (slot !== hoverIndex.value) hoverIndex.value = slot;
        runOnJS(onDragMove)(e.absoluteY, e.translationY);
      }
    },
    onDeactivate: (e) => {
      "worklet";
      if (activeIndex.value !== index) return;
      const wasLifted = lifted.value === 1;
      const wasCancelledMove = cancelledMove.value === 1;
      const to = hoverIndex.value;
      activeIndex.value = -1;
      hoverIndex.value = -1;
      dragY.value = 0;
      lifted.value = 0;
      cancelledMove.value = 0;
      scrollDelta.value = 0;
      runOnJS(onRelease)(index, to, wasLifted, wasCancelledMove, Boolean(e.canceled));
    },
    onFinalize: () => {
      "worklet";
      if (activeIndex.value !== index) return;
      activeIndex.value = -1;
      hoverIndex.value = -1;
      dragY.value = 0;
      lifted.value = 0;
      cancelledMove.value = 0;
      scrollDelta.value = 0;
      runOnJS(onAbort)();
    },
  });

  const animStyle = useAnimatedStyle(() => {
    const from = activeIndex.value;
    const isLifted = lifted.value === 1;
    if (from < 0 || !isLifted) {
      return {
        transform: [{ translateY: 0 }, { scale: 1 }],
        zIndex: 0,
        elevation: 0,
        backgroundColor: "transparent",
      };
    }
    if (from === index) {
      return {
        transform: [{ translateY: dragY.value }, { scale: withTiming(1.02, { duration: 120 }) }],
        zIndex: 10,
        elevation: 6,
        backgroundColor: liftedBg,
      };
    }
    const draggedH = heightsSV.value[from] ?? defaultHeight;
    const shift = blockShift(index, from, hoverIndex.value, draggedH);
    return {
      transform: [{ translateY: withTiming(shift, { duration: 150 }) }, { scale: 1 }],
      zIndex: 0,
      elevation: 0,
      backgroundColor: "transparent",
    };
  });

  const onMove = useCallback((dir: -1 | 1) => onDrop(index, index + dir), [onDrop, index]);
  const drag = useMemo<DragHandle>(
    () => ({ gesture: pan, canMoveUp: index > 0, canMoveDown: index < count - 1, onMove }),
    [pan, index, count, onMove],
  );

  return (
    <Animated.View
      onLayout={(e) => onBlockLayout(itemKey, e.nativeEvent.layout.height)}
      style={[styles.block, animStyle]}
    >
      {renderItem(item, drag, index)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: 10 },
  stillLifted: { borderWidth: 1, borderRadius: 10 },
});
