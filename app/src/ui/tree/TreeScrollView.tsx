import { createContext, useCallback, useContext, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from "react";
import { ScrollView as RNScrollView, View } from "react-native";
import { DragScrollContext } from "@/ui/DragGroup";
import { useStillScroll } from "@/ui/still";
import { useEdgeFade } from "@/ui/useEdgeFade";
import { edgeScrollStep } from "./agent-drag";

export type TreeScrollController = {
  /** Locks or unlocks scrolling while a machine or agent row is being held/dragged. */
  setScrollEnabled(enabled: boolean): void;
  /** Reads the list's current vertical scroll offset. */
  getScrollY(): number;
  /** Refreshes the list viewport's top edge in window coordinates before a drag begins. */
  measureViewport(): void;
  /** Computes a scroll step for a finger at window `absoluteY`, applies it, and returns the new scroll offset (or null if none). */
  stepEdgeScroll(absoluteY: number): number | null;
  /** Scrolls just enough to bring a row into sight (a tablet's list, whose agent may be chosen from the keyboard). */
  reveal(row: ComponentRef<typeof View> | null): void;
};

/** The space left around a row brought into sight, in dp: past the faded edge. */
const REVEAL = 36;

export const TreeScrollContext = createContext<TreeScrollController | null>(null);
export const useTreeScroll = () => useContext(TreeScrollContext);

/**
 * Scrollable container for the machine tree (used by the Machines tab and the conversation's agent drawer): exposes a
 * scroll lock and edge auto-scroll controller to nested `MachineList` and `MachineSection`s while keeping E Ink's still scroll props.
 * `pane` (a tablet's left pane): its rows fade out at an edge with more past it, and the selected one is kept in sight.
 */
export function TreeScrollView({ children, pane = false, onScroll, onLayout, onContentSizeChange, ...rest }: ComponentProps<typeof RNScrollView> & { pane?: boolean }) {
  const still = useStillScroll();
  const { edges, moved } = useEdgeFade(pane);
  const [scrollEnabled, setScrollEnabledState] = useState(true);
  const scrollRef = useRef<ComponentRef<typeof RNScrollView>>(null);
  const boxRef = useRef<ComponentRef<typeof View>>(null);
  const scrollY = useRef(0);
  const viewportTop = useRef(0);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);

  const setScrollEnabled = useCallback((enabled: boolean) => {
    scrollRef.current?.setNativeProps?.({ scrollEnabled: enabled });
    setScrollEnabledState(enabled);
  }, []);

  const measureViewport = useCallback(() => {
    boxRef.current?.measureInWindow?.((_x, y, _w, h) => {
      viewportTop.current = y;
      if (h > 0) viewportHeight.current = h;
    });
  }, []);

  const stepEdgeScroll = useCallback((absoluteY: number): number | null => {
    const step = edgeScrollStep(absoluteY, viewportTop.current, viewportHeight.current, scrollY.current, contentHeight.current);
    if (!step) return null;
    const maxScroll = Math.max(0, contentHeight.current - viewportHeight.current);
    const next = Math.max(0, Math.min(maxScroll, scrollY.current + step));
    if (next === scrollY.current) return null;
    scrollY.current = next;
    scrollRef.current?.scrollTo({ y: next, animated: false });
    return next;
  }, []);

  const reveal = useCallback((row: ComponentRef<typeof View> | null) => {
    if (!pane) return;
    boxRef.current?.measureInWindow?.((_x, top, _w, height) => row?.measureInWindow?.((_rx, y, _rw, h) => {
      if (!(height > 0 && h > 0)) return;
      const above = y - top - REVEAL, below = y + h - (top + height) + REVEAL;
      const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
      if (by) scrollRef.current?.scrollTo({ y: Math.max(0, scrollY.current + by), animated: true });
    }));
  }, [pane]);

  const controller = useMemo<TreeScrollController>(() => ({
    setScrollEnabled,
    getScrollY: () => scrollY.current,
    measureViewport,
    stepEdgeScroll,
    reveal,
  }), [measureViewport, reveal, setScrollEnabled, stepEdgeScroll]);

  return (
    <TreeScrollContext.Provider value={controller}>
      <DragScrollContext.Provider value={controller}>
      <View
        ref={boxRef}
        collapsable={false}
        style={{ flex: 1 }}
        onLayout={(e) => {
          viewportHeight.current = e.nativeEvent.layout.height;
          measureViewport();
        }}
      >
        <RNScrollView
          {...rest}
          {...still}
          ref={scrollRef}
          fadingEdgeLength={edges}
          scrollEnabled={scrollEnabled}
          scrollEventThrottle={16}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
            moved({ y: scrollY.current });
            onScroll?.(e);
          }}
          onLayout={(e) => {
            viewportHeight.current = e.nativeEvent.layout.height;
            moved({ viewport: viewportHeight.current });
            onLayout?.(e);
          }}
          onContentSizeChange={(w, h) => {
            contentHeight.current = h;
            moved({ content: h });
            onContentSizeChange?.(w, h);
          }}
        >
          {children}
        </RNScrollView>
      </View>
      </DragScrollContext.Provider>
    </TreeScrollContext.Provider>
  );
}
