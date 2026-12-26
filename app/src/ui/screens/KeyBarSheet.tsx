import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Dimensions, Pressable, ScrollView as RNScrollView, StyleSheet, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useSettings, useUi } from "@/stores";
import { DragGroup, DragScrollContext, type DragHandle, type DragScrollController } from "@/ui/DragGroup";
import { Icon } from "@/ui/Icon";
import { useMotion } from "@/ui/motion/useMotion";
import { PaneSheetDrag, PaneSheetScroll } from "@/ui/PaneSheet";
import { useStillScroll } from "@/ui/still";
import { DEFAULT_KEYBAR, KEYBAR_CATALOG, cleanKeyBar, isDefaultKeyBar, keyLabel, keyName, type BarKey } from "@/ui/terminal/keybar";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { edgeScrollStep } from "@/ui/tree/agent-drag";
import { isTablet } from "@/ui/useLandscape";

const ROW_HEIGHT = 50;
const keyId = (k: BarKey) => k;

/** Opens the key bar editor: a bottom panel inside the middle pane on tablets, or the sheet route on phones. */
export function openKeyBarEditor() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  const { width, height } = Dimensions.get("window");
  if (isTablet(width, height)) {
    useUi.getState().setPanel({ kind: "terminal-keys" });
    return;
  }
  router.push("/terminal-keys");
}

/** Moves the entry at `from` to slot `to`, returning a new array. */
export function moveKey<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * Editor for the terminal's key bar: keys currently on the bar can be dragged to reorder or removed (keeping at least
 * one), and unused keys can be added to the end. Opens as a native sheet on phones and inside `PaneSheet` on tablets.
 */
export function KeyBarSheet({ inPane }: { inPane?: boolean } = {}) {
  const t = useTheme();
  const motion = useMotion();
  const still = useStillScroll();
  const reportScroll = useContext(PaneSheetScroll);
  const setSheetDrag = useContext(PaneSheetDrag);
  const pane = inPane ?? Boolean(reportScroll);

  const rawKeys = useSettings((s) => s.terminalKeys);
  const keys = useMemo(() => cleanKeyBar(rawKeys), [rawKeys]);
  const onSet = useMemo(() => new Set<BarKey>(keys), [keys]);
  const available = useMemo(() => KEYBAR_CATALOG.filter((spec) => !onSet.has(spec.id)), [onSet]);
  const atDefault = isDefaultKeyBar(keys);
  const onlyOne = keys.length <= 1;

  const [scrollEnabled, setScrollEnabledState] = useState(true);
  const scrollRef = useRef<ComponentRef<typeof RNScrollView>>(null);
  const boxRef = useRef<ComponentRef<typeof View>>(null);
  const scrollY = useRef(0);
  const viewportTop = useRef(0);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);

  useEffect(() => () => { setSheetDrag?.(false); }, [setSheetDrag]);

  const setScrollEnabled = useCallback((enabled: boolean) => {
    scrollRef.current?.setNativeProps?.({ scrollEnabled: enabled });
    setScrollEnabledState(enabled);
    setSheetDrag?.(!enabled);
  }, [setSheetDrag]);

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

  const controller = useMemo<DragScrollController>(() => ({
    setScrollEnabled,
    getScrollY: () => scrollY.current,
    measureViewport,
    stepEdgeScroll,
  }), [measureViewport, setScrollEnabled, stepEdgeScroll]);

  const onDrop = useCallback((list: readonly BarKey[], from: number, to: number) => {
    if (from === to) return;
    useSettings.getState().update({ terminalKeys: moveKey(list, from, to) });
  }, []);

  const remove = useCallback((id: BarKey) => {
    const current = cleanKeyBar(useSettings.getState().terminalKeys);
    if (current.length <= 1) return;
    useSettings.getState().update({ terminalKeys: current.filter((k) => k !== id) });
  }, []);

  const add = useCallback((id: BarKey) => {
    const current = cleanKeyBar(useSettings.getState().terminalKeys);
    if (current.includes(id)) return;
    useSettings.getState().update({ terminalKeys: [...current, id] });
  }, []);

  const reset = useCallback(() => {
    useSettings.getState().update({ terminalKeys: [...DEFAULT_KEYBAR] });
  }, []);

  const renderOnBar = useCallback((id: BarKey, drag: DragHandle, index: number) => (
    <KeyBarRow
      id={id}
      first={index === 0}
      onlyOne={onlyOne}
      drag={drag}
      onRemove={remove}
    />
  ), [onlyOne, remove]);

  return (
    <DragScrollContext.Provider value={controller}>
      <View
        ref={boxRef}
        collapsable={false}
        style={[styles.sheet, pane ? styles.inPane : styles.full, { backgroundColor: t.c.raised }]}
        onLayout={(e) => {
          viewportHeight.current = e.nativeEvent.layout.height;
          measureViewport();
        }}
        accessibilityLabel="Key bar editor"
      >
        <RNScrollView
          ref={scrollRef}
          {...still}
          scrollEnabled={scrollEnabled}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            scrollY.current = y;
            reportScroll?.(y);
          }}
          onLayout={(e) => { viewportHeight.current = e.nativeEvent.layout.height; }}
          onContentSizeChange={(_w, h) => { contentHeight.current = h; }}
          contentContainerStyle={[styles.body, pane && styles.inPaneBody]}
          testID="key-bar-scroll"
        >
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.title, { color: t.c.foreground, fontWeight: "600" }]}>Key bar</Text>
              <Text style={{ color: t.c.idle, fontSize: 12.5, marginTop: 2 }}>
                Hold and drag to reorder. Changes apply right away.
              </Text>
            </View>
            <Pressable
              onPress={reset}
              disabled={atDefault}
              accessibilityRole="button"
              accessibilityLabel="Reset to default"
              accessibilityState={{ disabled: atDefault }}
              style={[
                styles.reset,
                { borderColor: atDefault ? t.c.border : t.c.accent, backgroundColor: t.c.surface },
                atDefault && !t.eink && { opacity: 0.45 },
                atDefault && t.eink && styles.dashed,
              ]}
            >
              <Text style={{ color: atDefault ? t.c.dim : t.c.foreground, fontSize: 12.5 }}>Reset to default</Text>
            </Pressable>
          </View>

          <Text accessibilityRole="header" style={[styles.groupTitle, { color: t.c.foreground }]}>
            {`On the bar (${keys.length})`}
          </Text>
          <View style={[styles.card, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
            <DragGroup
              items={keys}
              keyOf={keyId}
              motion={motion}
              defaultHeight={ROW_HEIGHT}
              onDrop={onDrop}
              renderItem={renderOnBar}
            />
          </View>
          {onlyOne ? (
            <Text style={{ color: t.c.idle, fontSize: 12, paddingHorizontal: 4, marginTop: 6 }}>
              At least one key must stay on the bar.
            </Text>
          ) : null}

          <Text accessibilityRole="header" style={[styles.groupTitle, styles.availTitle, { color: t.c.foreground }]}>
            Available keys
          </Text>
          <View style={[styles.card, styles.clip, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
            {available.length === 0 ? (
              <Text style={{ color: t.c.idle, fontSize: 13, paddingHorizontal: 12, paddingVertical: 14 }}>
                All keys are on the bar.
              </Text>
            ) : (
              available.map((spec, i) => (
                <Pressable
                  key={spec.id}
                  onPress={() => add(spec.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${spec.id}`}
                  style={({ pressed }) => [
                    styles.row,
                    i > 0 && { borderTopWidth: 1, borderTopColor: t.c.lineSoft },
                    pressed && !t.eink && { backgroundColor: t.c.hover },
                  ]}
                >
                  <KeyCap id={spec.id} />
                  <Text numberOfLines={1} style={[styles.name, { color: t.c.foreground, fontFamily: t.font.ui }]}>
                    {spec.name}
                  </Text>
                  <View style={styles.action}>
                    <Icon name="plus" size={16} color={t.c.accent} />
                  </View>
                </Pressable>
              ))
            )}
          </View>
        </RNScrollView>
      </View>
    </DragScrollContext.Provider>
  );
}

function KeyCap({ id }: { id: BarKey }) {
  const t = useTheme();
  return (
    <View style={[styles.cap, { backgroundColor: t.c.raised, borderColor: t.c.border }]}>
      <Text numberOfLines={1} style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 12 }}>
        {keyLabel(id)}
      </Text>
    </View>
  );
}

function DragDots() {
  const t = useTheme();
  return (
    <View style={styles.grip} accessible={false}>
      <View style={[styles.gripLine, { backgroundColor: t.c.dim }]} />
      <View style={[styles.gripLine, { backgroundColor: t.c.dim }]} />
      <View style={[styles.gripLine, { backgroundColor: t.c.dim }]} />
    </View>
  );
}

function KeyBarRow({
  id, first, onlyOne, drag, onRemove,
}: {
  id: BarKey;
  first: boolean;
  onlyOne: boolean;
  drag: DragHandle;
  onRemove: (id: BarKey) => void;
}) {
  const t = useTheme();
  const a11yActions = useMemo(() => {
    const list: { name: string; label: string }[] = [];
    if (drag.canMoveUp) list.push({ name: "moveUp", label: "Move up" });
    if (drag.canMoveDown) list.push({ name: "moveDown", label: "Move down" });
    return list.length ? list : undefined;
  }, [drag.canMoveUp, drag.canMoveDown]);

  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: t.c.lineSoft }]}>
      <GestureDetector gesture={drag.gesture}>
        <View
          collapsable={false}
          style={styles.dragArea}
          accessibilityLabel={`on bar ${id}`}
          accessibilityHint="Hold and drag to reorder"
          accessibilityActions={a11yActions}
          onAccessibilityAction={a11yActions ? (e) => {
            if (e.nativeEvent.actionName === "moveUp") drag.onMove(-1);
            else if (e.nativeEvent.actionName === "moveDown") drag.onMove(1);
          } : undefined}
        >
          <DragDots />
          <KeyCap id={id} />
          <Text numberOfLines={1} style={[styles.name, { color: t.c.foreground, fontFamily: t.font.ui }]}>
            {keyName(id)}
          </Text>
        </View>
      </GestureDetector>
      <Pressable
        onPress={() => onRemove(id)}
        disabled={onlyOne}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${id}`}
        accessibilityState={{ disabled: onlyOne }}
        hitSlop={4}
        style={[
          styles.action,
          onlyOne && !t.eink && { opacity: 0.3 },
          onlyOne && t.eink && styles.dashedAction,
        ]}
      >
        <Icon name="minus" size={16} color={onlyOne ? t.c.dim : t.c.idle} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {},
  full: { flex: 1 },
  inPane: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 32 },
  inPaneBody: { paddingTop: 6, paddingBottom: 24 },
  header: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 },
  title: { fontSize: 19 },
  reset: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  dashed: { borderStyle: "dashed" },
  dashedAction: { borderWidth: 1, borderStyle: "dashed", borderRadius: 10 },
  groupTitle: { fontSize: 14, fontWeight: "500", marginBottom: 8, paddingHorizontal: 4 },
  availTitle: { marginTop: 22 },
  card: { borderWidth: 1, borderRadius: 14 },
  clip: { overflow: "hidden" },
  row: { minHeight: ROW_HEIGHT, flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingVertical: 8, gap: 10 },
  dragArea: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "stretch" },
  grip: { width: 16, alignItems: "center", justifyContent: "center", gap: 3 },
  gripLine: { width: 12, height: 1.5, borderRadius: 1 },
  cap: { minWidth: 52, height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  name: { flex: 1, minWidth: 0, fontSize: 14 },
  action: { width: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
