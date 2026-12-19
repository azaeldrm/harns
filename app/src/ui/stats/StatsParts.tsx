import { memo, useCallback, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { weeksThatFit } from "@harns/core/model/activity.js";
import { partHeights } from "@harns/core/model/stats.js";
import {
  SHOWN_MODELS,
  STATS_PARTS,
  activityColor,
  activityDetail,
  activityView,
  containersView,
  limitsView,
  machinesView,
  modelSpanView,
  modelStyle,
  modelsOver,
  modelsView,
  todayView,
  weekView,
  type tokenFigures,
} from "@harns/core/model/stats-parts.js";
import { useAgentCounts, useContainerReads, useMachineRows } from "@/services/stats-live";
import { useSettings } from "@/stores";
import { useUsage } from "@/stores/usage";
import { Icon } from "@/ui/Icon";
import { ProgramLogo, type Program } from "@/ui/ProgramLogo";
import { Text } from "@/ui/Text";
import { stillTrack } from "@/ui/still";
import { useTheme } from "@/ui/theme";

const TITLES = Object.fromEntries(STATS_PARTS.map((p) => [p.id, p.title]));

/** Height of Today's 14 daily columns (also each column's touch height). */
export const DAY_BAR_HEIGHT = 88;
/** Activity grid square size and gap between squares in dp. */
export const ACTIVITY_SQUARE = 12;
export const ACTIVITY_GAP = 3;
export const ACTIVITY_HEIGHT = 7 * ACTIVITY_SQUARE + 6 * ACTIVITY_GAP;
/** Default width before onLayout measures the Activity container. */
const INITIAL_ACTIVITY_WIDTH = 320;
/** Row height, gap and fixed body height for Models so switching span never shifts the scroll layout. */
const MODEL_ROW_HEIGHT = 22;
const MODEL_ROW_GAP = 6;
export const MODEL_FOOTPRINT = (SHOWN_MODELS + 1) * MODEL_ROW_HEIGHT + SHOWN_MODELS * MODEL_ROW_GAP;

type TokenFigures = ReturnType<typeof tokenFigures>;
type TodayBar = { key: string; share: number; today: boolean; color: string; opacity: number; detail: string };
type ActivityDay = { key: string; start: number; tokens: number; level: number };
type ModelRow = { key: string; name: string; fresh: number; color: string; share: string; tokens: string; width: number; detail: string };
type Meter = { label: string; value: number | null; width: number; color: string | null; text: string; short: string; detail: string };
type MachineViewRow = {
  key: string;
  name: string;
  isLocal: boolean;
  online: boolean;
  agents: string;
  agentsColor: string;
  nameColor: string;
  dotColor: string;
  detail: string;
  cpu: Meter;
  mem: Meter;
  gpu: Meter | null;
};
type ContainerRow = { key: string; name: string; up: string; color: string; detail: string };
type ContainerHost = { key: string; name: string; isLocal: boolean; detail: string | null; summary: string; summaryColor: string; rows: ContainerRow[] };
type WeekRow = { id: string; name: string; tokens: string; width: number; color: string };

/** Toggles a single selected item key per part; tapping the same key hides its detail. */
function useDetailKey() {
  const [picked, setPicked] = useState<string | null>(null);
  const toggle = useCallback((key: string) => setPicked((cur) => (cur === key ? null : key)), []);
  return { picked, toggle };
}

/**
 * Picks the activity day under `(x, y)` inside an activity grid of `width × height` holding `weeks` (7 rows each).
 * Returns null when the coordinates are missing, outside the grid, or land on a future (null) slot.
 */
export function pickActivityDay(
  weeks: (ActivityDay | null)[][],
  x: number | undefined,
  y: number | undefined,
  width: number,
  height: number,
): ActivityDay | null {
  if (!weeks.length || width <= 0 || height <= 0) return null;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const col = Math.max(0, Math.min(weeks.length - 1, Math.floor((x / width) * weeks.length)));
  const row = Math.max(0, Math.min(6, Math.floor((y / height) * 7)));
  return weeks[col]?.[row] ?? null;
}

/**
 * One section of the Stats tab: uppercase title with an optional right-hand note (or button), the part's body, and an
 * optional single-line tap detail underneath.
 */
function PartSection({
  id,
  note,
  tokens = false,
  detail,
  children,
}: {
  id: string;
  note?: ReactNode;
  tokens?: boolean;
  detail?: string | null;
  children: ReactNode;
}) {
  const t = useTheme();
  const title = TITLES[id] ?? id;
  return (
    <View style={styles.section} testID={`part-${id}`}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: t.c.dim }]}>
          {title.toUpperCase()}
        </Text>
        {typeof note === "string" ? (
          <View style={styles.noteRow}>
            {tokens ? <Icon name="coins" size={13} color={t.c.dim} /> : null}
            <Text style={[styles.noteText, { color: t.c.dim }]}>{note}</Text>
          </View>
        ) : (
          note ?? null
        )}
      </View>
      {children}
      {detail ? (
        <Text testID={`detail-${id}`} numberOfLines={1} style={[styles.detail, { color: t.c.muted }]}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

/** One horizontal meter bar (used by Limits and Machines), tappable for its detail. */
function MeterBar({
  testID,
  label,
  percentWidth,
  hasValue,
  color,
  text,
  detail,
  selected,
  onPress,
}: {
  testID: string;
  label: string;
  percentWidth: number;
  hasValue: boolean;
  color: string | null;
  text: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={detail}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={6}
      style={styles.meter}
    >
      <Text style={[styles.meterLabel, { color: t.c.dim }]}>{label}</Text>
      <View style={[styles.barTrack, { backgroundColor: t.c.border }, stillTrack(t)]}>
        {hasValue ? (
          <View style={[styles.barFill, { width: `${percentWidth}%`, backgroundColor: color ?? t.c.accent }]} />
        ) : null}
      </View>
      <Text style={[styles.meterVal, { color: t.c.muted }]}>{text}</Text>
    </Pressable>
  );
}

/** Today: four headline figures across and 14 tappable daily columns with their range caption. */
export const TodayPart = memo(function TodayPart({ figures }: { figures: TokenFigures }) {
  const t = useTheme();
  const counts = useAgentCounts();
  const { picked, toggle } = useDetailKey();
  const view = todayView(t.c, figures, counts);
  const bars = view.bars as TodayBar[];
  const detail = bars.find((b) => b.key === picked)?.detail ?? null;
  return (
    <PartSection id="today" detail={detail}>
      <View style={styles.todayBody}>
        <View style={styles.figuresRow}>
          {view.figures.map((f) => (
            <View key={f.id} style={styles.figure}>
              <Text style={[styles.figureVal, { color: f.color }]}>{f.value}</Text>
              <Text style={[styles.figureLabel, { color: t.c.dim }]}>{f.label}</Text>
            </View>
          ))}
        </View>
        <View style={styles.columnsBlock}>
          <View style={styles.columnsRow}>
            {bars.map((b) => {
              const selected = picked === b.key;
              const bg = t.eink && !b.today && b.share === 0 ? t.c.lineSoft : b.color;
              return (
                <Pressable
                  key={b.key}
                  testID={`today-bar-${b.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={b.detail}
                  accessibilityState={{ selected }}
                  onPress={() => toggle(b.key)}
                  style={styles.dayCol}
                >
                  <View
                    style={[
                      styles.dayBar,
                      {
                        height: Math.max(2, Math.round(DAY_BAR_HEIGHT * b.share)),
                        backgroundColor: bg,
                        opacity: t.eink || selected ? 1 : b.opacity,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
          <View style={styles.axisRow}>
            <Text style={[styles.axisText, { color: t.c.dim }]}>{view.from}</Text>
            <Text style={[styles.axisText, { color: t.c.dim }]}>{view.to}</Text>
          </View>
        </View>
      </View>
    </PartSection>
  );
});

/** Limits left: one row per installed service with its 5h and 7d bars, or its error message when unread. */
export const LimitsPart = memo(function LimitsPart() {
  const t = useTheme();
  const quota = useUsage((s) => s.quota);
  const { picked, toggle } = useDetailKey();
  const rows = limitsView(t.c, quota);
  if (!rows.length) return null;
  let detail: string | null = null;
  for (const r of rows) {
    if (r.error) continue;
    for (const w of r.windows) {
      if (picked === `${r.id}:${w.label}`) detail = w.detail;
    }
  }
  return (
    <PartSection id="limits" detail={detail}>
      <View style={styles.listGap}>
        {rows.map((r) => (
          <View key={r.id} testID={`limit-row-${r.id}`} style={styles.twoLineRow}>
            <View style={styles.serviceHead}>
              <ProgramLogo program={r.program as Program} size={16} color={t.c.muted} />
              <Text numberOfLines={1} style={[styles.rowName, { color: t.c.foreground }]}>
                {r.name}
              </Text>
            </View>
            {r.error ? (
              <Text style={[styles.errorText, { color: t.c.muted }]}>{r.error}</Text>
            ) : (
              <View style={styles.metersRow}>
                {r.windows.map((w) => {
                  const key = `${r.id}:${w.label}`;
                  return (
                    <MeterBar
                      key={w.label}
                      testID={`limit-${r.id}-${w.label}`}
                      label={w.label}
                      percentWidth={w.left ?? 0}
                      hasValue={w.left != null}
                      color={w.color}
                      text={w.text}
                      detail={w.detail}
                      selected={picked === key}
                      onPress={() => toggle(key)}
                    />
                  );
                })}
              </View>
            )}
          </View>
        ))}
      </View>
    </PartSection>
  );
});

/** Activity: contribution squares sized to the measured width, with one press responder that picks the tapped day. */
export const ActivityPart = memo(function ActivityPart() {
  const t = useTheme();
  const activity = useUsage((s) => s.activity);
  const [width, setWidth] = useState(0);
  const { picked, toggle } = useDetailKey();
  const memoRef = useRef<unknown>(null);
  const gridWidth = width > 0 ? width : INITIAL_ACTIVITY_WIDTH;
  const count = weeksThatFit(gridWidth, ACTIVITY_SQUARE, ACTIVITY_GAP);
  const chart = (memoRef.current = activityView(memoRef.current, activity, count));
  const weeks = chart.weeks as (ActivityDay | null)[][];

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const measured = Math.floor(e.nativeEvent.layout.width);
    if (measured > 0) setWidth(measured);
  }, []);

  let selectedDay: ActivityDay | null = null;
  if (picked) {
    for (const week of weeks) {
      for (const day of week) {
        if (day && day.key === picked) selectedDay = day;
      }
    }
  }
  const detail = selectedDay ? activityDetail(selectedDay) : null;

  return (
    <PartSection id="activity" note={chart.note} tokens detail={detail}>
      <Pressable
        testID="activity-grid"
        accessibilityRole="button"
        accessibilityLabel={detail ?? `Activity, ${chart.note}`}
        onLayout={onLayout}
        onPress={(e) => {
          const day = pickActivityDay(
            weeks,
            e.nativeEvent?.locationX,
            e.nativeEvent?.locationY,
            gridWidth,
            ACTIVITY_HEIGHT,
          );
          if (day) toggle(day.key);
        }}
        style={styles.activityResponder}
      >
        <View pointerEvents="none" style={styles.activityWeeks}>
          {weeks.map((week, wi) => (
            <View key={wi} style={styles.activityCol}>
              {week.map((day, di) =>
                day ? (
                  <View
                    key={day.key}
                    style={[
                      styles.activitySquare,
                      { backgroundColor: activityColor(t.c, day) },
                      t.eink && !day.level && { borderWidth: 1, borderColor: t.c.lineSoft },
                      picked === day.key && { borderWidth: 1.5, borderColor: t.c.foreground },
                    ]}
                  />
                ) : (
                  <View key={`empty-${wi}-${di}`} style={styles.activitySquare} />
                ),
              )}
            </View>
          ))}
        </View>
      </Pressable>
    </PartSection>
  );
});

/** Models: token share by model in either the stacked column with legend or ranked bars, keeping one height across spans. */
export const ModelsPart = memo(function ModelsPart({ figures }: { figures: TokenFigures }) {
  const t = useTheme();
  const savedStyle = useSettings((s) => s.modelsStyle);
  const savedSpan = useSettings((s) => s.modelsSpan);
  const updateSettings = useSettings((s) => s.update);
  const { picked, toggle } = useDetailKey();

  const span = modelSpanView(savedSpan);
  const style = modelStyle(savedStyle);
  const view = modelsView(t.c, modelsOver(figures, span.span));
  const empty = view.empty;
  const rows = view.rows as ModelRow[];
  const detail = rows.find((r) => r.key === picked)?.detail ?? null;

  const spanButton = (
    <Pressable
      testID="models-span"
      accessibilityRole="button"
      accessibilityLabel={span.hint}
      onPress={() => updateSettings({ modelsSpan: span.next })}
      style={({ pressed }) => [styles.spanBtn, pressed && !t.eink && { backgroundColor: t.c.hover }]}
    >
      <Text style={[styles.spanText, { color: t.c.muted }]}>{span.label}</Text>
    </Pressable>
  );

  if (empty) {
    return (
      <PartSection id="models" note={spanButton}>
        <View testID="models-body" style={styles.modelsFootprint}>
          <Text style={[styles.emptyText, { color: t.c.dim }]}>{empty}</Text>
        </View>
      </PartSection>
    );
  }

  if (style === "bars") {
    return (
      <PartSection id="models" note={spanButton} detail={detail}>
        <View testID="models-body" style={[styles.modelsFootprint, styles.modelsBarsList]}>
          {rows.map((m) => (
            <Pressable
              key={m.key}
              testID={`model-bar-${m.key}`}
              accessibilityRole="button"
              accessibilityLabel={m.detail}
              accessibilityState={{ selected: picked === m.key }}
              onPress={() => toggle(m.key)}
              style={styles.modelRow}
            >
              <Text numberOfLines={1} style={[styles.barModelName, { color: t.c.muted }]}>
                {m.name}
              </Text>
              <View style={[styles.flatTrack, stillTrack(t)]}>
                <View style={[styles.barFill, { width: `${m.width}%`, backgroundColor: m.color }]} />
              </View>
              <Text style={[styles.modelShare, { color: t.c.muted }]}>{m.share}</Text>
            </Pressable>
          ))}
        </View>
      </PartSection>
    );
  }

  const columnHeight = rows.length * MODEL_ROW_HEIGHT + Math.max(0, rows.length - 1) * MODEL_ROW_GAP;
  const heights = partHeights(rows.map((m) => m.fresh), columnHeight, 2, 2);

  return (
    <PartSection id="models" note={spanButton} detail={detail}>
      <View testID="models-body" style={[styles.modelsFootprint, styles.modelsColumnWrap]}>
        <View style={[styles.stackedColumn, { height: columnHeight }]}>
          {rows.map((m, i) => (
            <Pressable
              key={m.key}
              testID={`model-part-${m.key}`}
              accessibilityRole="button"
              accessibilityLabel={m.detail}
              accessibilityState={{ selected: picked === m.key }}
              onPress={() => toggle(m.key)}
              style={[styles.columnSlice, { height: heights[i], backgroundColor: m.color }]}
            />
          ))}
        </View>
        <View style={styles.legendList}>
          {rows.map((m) => (
            <Pressable
              key={m.key}
              testID={`model-row-${m.key}`}
              accessibilityRole="button"
              accessibilityLabel={m.detail}
              accessibilityState={{ selected: picked === m.key }}
              onPress={() => toggle(m.key)}
              style={styles.modelRow}
            >
              <View style={[styles.swatch, { backgroundColor: m.color }]} />
              <Text numberOfLines={1} style={[styles.legendName, { color: t.c.muted }]}>
                {m.name}
              </Text>
              <Text style={[styles.modelShare, { color: t.c.muted }]}>{m.share}</Text>
              <Text style={[styles.modelTokens, { color: t.c.dim }]}>{m.tokens}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </PartSection>
  );
});

/** Machines: two lines per online machine (name + agents, then aligned CPU/mem/GPU bars), one line when offline. */
export const MachinesPart = memo(function MachinesPart({ active }: { active: boolean }) {
  const t = useTheme();
  const rows = useMachineRows(active);
  const { picked, toggle } = useDetailKey();
  const view = machinesView(t.c, rows, undefined);
  const note = view.note;
  const list = view.rows as MachineViewRow[];
  if (!list.length) return null;

  let detail: string | null = null;
  for (const r of list) {
    if (!r.online) continue;
    for (const m of [r.cpu, r.mem, r.gpu]) {
      if (m && picked === `${r.key}:${m.label}`) detail = `${r.name} · ${m.detail}`;
    }
  }

  return (
    <PartSection id="machines" note={note} detail={detail}>
      <View style={styles.listGap}>
        {list.map((r) => (
          <View key={r.key} testID={`machine-row-${r.key}`} style={styles.twoLineRow}>
            <View style={styles.machineHead}>
              <Icon name={r.isLocal ? "monitor" : "hard-drive"} size={14} color={t.c.muted} />
              <Text numberOfLines={1} style={[styles.rowName, { color: r.nameColor }]}>
                {r.name}
              </Text>
              <View style={[styles.dot, { backgroundColor: r.dotColor }]} />
              <View style={styles.spacer} />
              <Text style={[styles.meta, { color: r.agentsColor }]}>{r.agents}</Text>
            </View>
            {r.online ? (
              <View style={styles.machineMetersRow}>
                <MeterBar
                  testID={`machine-meter-${r.key}-cpu`}
                  label={r.cpu.label}
                  percentWidth={r.cpu.width}
                  hasValue={r.cpu.value != null}
                  color={r.cpu.color}
                  text={r.cpu.text}
                  detail={`${r.name} · ${r.cpu.detail}`}
                  selected={picked === `${r.key}:cpu`}
                  onPress={() => toggle(`${r.key}:cpu`)}
                />
                <MeterBar
                  testID={`machine-meter-${r.key}-mem`}
                  label={r.mem.label}
                  percentWidth={r.mem.width}
                  hasValue={r.mem.value != null}
                  color={r.mem.color}
                  text={r.mem.text}
                  detail={`${r.name} · ${r.mem.detail}`}
                  selected={picked === `${r.key}:mem`}
                  onPress={() => toggle(`${r.key}:mem`)}
                />
                {r.gpu ? (
                  <MeterBar
                    testID={`machine-meter-${r.key}-gpu`}
                    label={r.gpu.label}
                    percentWidth={r.gpu.width}
                    hasValue={r.gpu.value != null}
                    color={r.gpu.color}
                    text={r.gpu.text}
                    detail={`${r.name} · ${r.gpu.detail}`}
                    selected={picked === `${r.key}:gpu`}
                    onPress={() => toggle(`${r.key}:gpu`)}
                  />
                ) : (
                  <View testID={`machine-gpu-empty-${r.key}`} style={styles.emptySlot} />
                )}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </PartSection>
  );
});

/** Containers: running Docker containers per machine; only mounted while the Containers part is enabled. */
export const ContainersPart = memo(function ContainersPart({ active }: { active: boolean }) {
  const t = useTheme();
  const reads = useContainerReads(active);
  const { picked, toggle } = useDetailKey();
  const view = containersView(t.c, reads, undefined);
  const note = view.note;
  const message = view.message;
  const hosts = view.machines as ContainerHost[];

  if (message) {
    return (
      <PartSection id="containers">
        <Text style={[styles.emptyText, { color: t.c.dim }]}>{message}</Text>
      </PartSection>
    );
  }

  let detail: string | null = null;
  for (const m of hosts) {
    if (m.detail && picked === `m:${m.key}`) detail = m.detail;
    for (const c of m.rows) {
      if (picked === `c:${m.key}:${c.key}`) detail = c.detail;
    }
  }

  return (
    <PartSection id="containers" note={note} detail={detail}>
      <View style={styles.listGap}>
        {hosts.map((m) => {
          const headContent = (
            <>
              <Icon name={m.isLocal ? "monitor" : "hard-drive"} size={14} color={t.c.muted} />
              <Text numberOfLines={1} style={[styles.rowName, { color: t.c.foreground }]}>
                {m.name}
              </Text>
              <View style={styles.spacer} />
              <Text style={[styles.meta, { color: m.summaryColor }]}>{m.summary}</Text>
            </>
          );
          return (
            <View key={m.key} style={styles.containerGroup}>
              {m.detail ? (
                <Pressable
                  testID={`containers-host-${m.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={m.detail}
                  accessibilityState={{ selected: picked === `m:${m.key}` }}
                  onPress={() => toggle(`m:${m.key}`)}
                  style={styles.machineHead}
                >
                  {headContent}
                </Pressable>
              ) : (
                <View style={styles.machineHead}>{headContent}</View>
              )}
              {m.rows.map((c) => {
                const key = `c:${m.key}:${c.key}`;
                return (
                  <Pressable
                    key={c.key}
                    testID={`container-${m.key}-${c.key}`}
                    accessibilityRole="button"
                    accessibilityLabel={c.detail}
                    accessibilityState={{ selected: picked === key }}
                    onPress={() => toggle(key)}
                    style={styles.containerRow}
                  >
                    <View style={[styles.dot, { backgroundColor: c.color }]} />
                    <Text numberOfLines={1} style={[styles.containerName, { color: t.c.muted }]}>
                      {c.name}
                    </Text>
                    <Text style={[styles.meta, { color: t.c.dim }]}>{c.up}</Text>
                  </Pressable>
                );
              })}
            </View>
          );
        })}
      </View>
    </PartSection>
  );
});

/** This week by harness: each active harness's tokens over the last seven days as a bar against the busiest. */
export const WeekPart = memo(function WeekPart({ figures }: { figures: TokenFigures }) {
  const t = useTheme();
  const rows = weekView(t.c, figures.week) as WeekRow[];
  if (!rows.length) return null;
  return (
    <PartSection id="week">
      <View style={styles.weekList}>
        {rows.map((h) => (
          <View key={h.id} testID={`week-row-${h.id}`} style={styles.weekRow}>
            <Text numberOfLines={1} style={[styles.weekName, { color: t.c.muted }]}>
              {h.name}
            </Text>
            <View style={[styles.flatTrack, stillTrack(t)]}>
              <View style={[styles.barFill, { width: `${h.width}%`, backgroundColor: h.color }]} />
            </View>
            <Text style={[styles.weekTokens, { color: t.c.foreground }]}>{h.tokens}</Text>
          </View>
        ))}
      </View>
    </PartSection>
  );
});

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", minHeight: 20 },
  sectionTitle: { flex: 1, fontSize: 12, fontWeight: "600", letterSpacing: 0.6 },
  noteRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  noteText: { fontSize: 12, fontVariant: ["tabular-nums"] },
  detail: { fontSize: 12, marginTop: 2 },
  todayBody: { gap: 16 },
  figuresRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  figure: { gap: 2 },
  figureVal: { fontSize: 22, fontWeight: "600", fontVariant: ["tabular-nums"] },
  figureLabel: { fontSize: 12 },
  columnsBlock: { gap: 6 },
  columnsRow: { flexDirection: "row", alignItems: "flex-end", gap: 4, height: DAY_BAR_HEIGHT },
  dayCol: { flex: 1, height: DAY_BAR_HEIGHT, justifyContent: "flex-end" },
  dayBar: { width: "100%", borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  axisRow: { flexDirection: "row", justifyContent: "space-between" },
  axisText: { fontSize: 12 },
  listGap: { gap: 14 },
  twoLineRow: { gap: 6 },
  serviceHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowName: { fontSize: 14, flexShrink: 1 },
  errorText: { fontSize: 13 },
  metersRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  machineMetersRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  meter: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 5, minHeight: 26 },
  meterLabel: { fontSize: 12 },
  barTrack: { flex: 1, minWidth: 16, height: 6, borderRadius: 3, overflow: "hidden" },
  flatTrack: { flex: 1, minWidth: 16, height: 6, borderRadius: 3, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 3 },
  meterVal: { minWidth: 32, textAlign: "right", fontSize: 12, fontVariant: ["tabular-nums"] },
  emptySlot: { flex: 1 },
  activityResponder: { width: "100%", height: ACTIVITY_HEIGHT },
  activityWeeks: { flexDirection: "row", justifyContent: "space-between", width: "100%", height: ACTIVITY_HEIGHT },
  activityCol: { gap: ACTIVITY_GAP },
  activitySquare: { width: ACTIVITY_SQUARE, height: ACTIVITY_SQUARE, borderRadius: 2 },
  spanBtn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
    marginRight: -10,
    marginVertical: -12,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  spanText: { fontSize: 12 },
  modelsFootprint: { height: MODEL_FOOTPRINT },
  modelsBarsList: { gap: MODEL_ROW_GAP },
  modelsColumnWrap: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  stackedColumn: { width: 14, gap: 2 },
  columnSlice: { width: "100%", borderRadius: 2 },
  legendList: { flex: 1, minWidth: 0, gap: MODEL_ROW_GAP },
  modelRow: { height: MODEL_ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  legendName: { flex: 1, minWidth: 0, fontSize: 13 },
  barModelName: { width: 112, fontSize: 13 },
  modelShare: { minWidth: 36, textAlign: "right", fontSize: 12, fontVariant: ["tabular-nums"] },
  modelTokens: { minWidth: 48, textAlign: "right", fontSize: 12, fontVariant: ["tabular-nums"] },
  machineHead: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  spacer: { flex: 1 },
  meta: { fontSize: 12, fontVariant: ["tabular-nums"] },
  containerGroup: { gap: 6 },
  containerRow: { paddingLeft: 20, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 26 },
  containerName: { flex: 1, minWidth: 0, fontSize: 13 },
  emptyText: { fontSize: 13 },
  weekList: { gap: 8 },
  weekRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 22 },
  weekName: { width: 96, fontSize: 13 },
  weekTokens: { minWidth: 48, textAlign: "right", fontSize: 12, fontVariant: ["tabular-nums"] },
});
