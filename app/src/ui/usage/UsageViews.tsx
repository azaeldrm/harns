import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { dailyUsage, formatTokens } from "@harns/core/model/token-usage.js";
import { brightest, rangeColor } from "@harns/core/model/tones.js";
import { refreshUsage } from "@/services/usage-controller";
import { dayBars, dayPrograms, percentLeft, type Quota } from "@/services/usage";
import { useUsage } from "@/stores/usage";
import { Icon } from "@/ui/Icon";
import { ProgramLogo } from "@/ui/ProgramLogo";
import { mix, useTheme } from "@/ui/theme";
import { Busy, ScrollView, stillTrack } from "../still";
import { background } from "@/services/background";

const CHART_HEIGHT = 132;

/** The 14 days (core's dailyUsage over every machine). */
function useDays() {
  const byMachine = useUsage((s) => s.byMachine);
  const days = useMemo(() => dailyUsage(byMachine, Date.now(), 14), [byMachine]);
  return { days, today: days.at(-1) };
}

/** One window cell in the Limits left table: percent left over a thin bar that fills with what is left, coloured by what is used. */
function LimitCell({ service, label, left }: { service: string; label: string; left: number | null }) {
  const t = useTheme();
  const fill = left == null ? 0 : Math.max(0, Math.min(100, left));
  const used = left == null ? 0 : (100 - fill) / 100;
  return (
    <View style={styles.limitCell} accessible accessibilityLabel={`${service} ${label} ${left == null ? "unknown" : `${left}% left`}`}>
      <Text style={[styles.limitVal, { color: left == null ? t.c.muted : t.c.foreground }]}>{left == null ? "—" : `${left}%`}</Text>
      <View style={[styles.limitTrack, { backgroundColor: t.c.border }, stillTrack(t)]}>
        {left != null && <View testID={`limit-fill-${service}-${label}`} style={[styles.limitFill, { width: `${fill}%`, backgroundColor: rangeColor(t.c, used) }]} />}
      </View>
    </View>
  );
}

/** One service row in the Limits left table: logo and name at the left, 5-hour and Weekly cells (or an error/status across both) at the right. */
function LimitRow({ id, name, program, q, last }: { id: string; name: string; program: "claude-code" | "codex" | "antigravity"; q?: Quota; last: boolean }) {
  const t = useTheme();
  return (
    <View testID={`limit-row-${id}`} style={[styles.limitRow, !last && { borderBottomWidth: 1, borderBottomColor: t.c.border }]}>
      <View style={styles.limitName}>
        <ProgramLogo program={program} size={18} color={t.c.muted} />
        <Text style={[styles.limitNameText, { color: t.c.foreground }]} numberOfLines={2}>{name}</Text>
      </View>
      <View style={styles.limitCols}>
        {!q || q.error ? (
          <Text style={[styles.limitError, { color: t.c.muted }]} accessibilityLabel={`${name} ${q?.error ?? "Reading…"}`}>{q?.error ?? "Reading…"}</Text>
        ) : (
          <>
            <LimitCell service={name} label="5-hour" left={percentLeft(q.fiveHour)} />
            <LimitCell service={name} label="Weekly" left={percentLeft(q.sevenDay)} />
          </>
        )}
      </View>
    </View>
  );
}

/**
 * Usage as a sheet over the tree (long-press the strip): the selected day's fresh tokens, 14 selectable daily bars,
 * the per-program breakdown for that day, and the Limits left table for Claude Code, Codex and Antigravity.
 */
export function UsageSheet() {
  const t = useTheme();
  const { days } = useDays();
  const quota = useUsage((s) => s.quota);
  const at = useUsage((s) => s.at);
  const errors = useUsage((s) => s.errors);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  useEffect(() => { if (!at || Date.now() - at > 60_000) background(refreshUsage()); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cols = useMemo(() => dayBars(days), [days]);
  const selectedIndex = useMemo(() => {
    const idx = selectedKey ? days.findIndex((d: any) => d.key === selectedKey) : -1;
    return idx >= 0 ? idx : Math.max(0, days.length - 1);
  }, [days, selectedKey]);
  const selectedDay = days[selectedIndex];
  const selectedBar = cols[selectedIndex];
  const programs = useMemo(() => dayPrograms(selectedDay), [selectedDay]);
  const activeBar = brightest(t.c);
  const mutedBar = t.eink ? t.c.lineSoft : mix(t.c.muted, t.c.raised, 0.31);

  const limitRows: { id: "Claude" | "Codex" | "Antigravity"; name: string; program: "claude-code" | "codex" | "antigravity"; q?: Quota }[] = [
    { id: "Claude", name: "Claude Code", program: "claude-code", q: quota.Claude },
    { id: "Codex", name: "Codex", program: "codex", q: quota.Codex },
    // only where a machine has agy: "Not installed" (or no reading yet) shows no row
    ...(quota.Antigravity && quota.Antigravity.error !== "Not installed"
      ? [{ id: "Antigravity" as const, name: "Antigravity", program: "antigravity" as const, q: quota.Antigravity }]
      : []),
  ];
  const failed = Object.keys(errors).length;
  const dayLabel = selectedBar?.label ?? "Today";
  const totalText = formatTokens(selectedDay?.fresh ?? 0);

  return (
    <ScrollView style={[styles.sheet, { backgroundColor: t.c.raised }]} contentContainerStyle={styles.pane} accessibilityLabel="Usage">
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={[styles.heading, { color: t.c.foreground }]}>Usage</Text>
        <Pressable onPress={() => background(refreshUsage())} accessibilityRole="button" accessibilityLabel="Refresh usage" style={styles.ib}>
          <Icon name="restart" size={20} color={t.c.muted} />
        </Pressable>
      </View>

      <View style={styles.headline}>
        <Text testID="usage-day-label" style={{ color: t.c.muted, fontSize: 13 }}>{dayLabel}, every machine</Text>
        <View style={styles.totalRow} accessible accessibilityLabel={`${selectedBar?.today !== false ? "Today's" : dayLabel} tokens: ${totalText} fresh tokens`}>
          <Text testID="usage-total" style={[styles.big, { color: t.c.foreground }]}>{totalText}</Text>
          <Text style={{ fontSize: 14, color: t.c.muted }}>fresh tokens</Text>
        </View>
      </View>

      <View style={styles.chartSection}>
        <View style={styles.chart} accessibilityLabel="Last 14 days">
          {cols.map((b, idx) => {
            const selected = idx === selectedIndex;
            const height = Math.max(2, Math.round(CHART_HEIGHT * b.share));
            return (
              <Pressable
                key={b.key}
                testID={`day-${b.key}`}
                accessibilityRole="button"
                accessibilityLabel={`${b.label}, ${formatTokens(b.total)} fresh tokens`}
                accessibilityState={{ selected }}
                onPress={() => setSelectedKey(b.key)}
                style={styles.dayCol}
              >
                <View testID={`bar-${b.key}`} style={[styles.dayBar, { height, backgroundColor: selected ? activeBar : mutedBar }]} />
              </Pressable>
            );
          })}
        </View>
        <View style={styles.axis}>
          <Text style={{ color: t.c.muted, fontSize: 12 }}>{cols[0]?.shortDate ?? ""}</Text>
          <Text style={{ color: t.c.muted, fontSize: 12 }}>Today</Text>
        </View>
      </View>

      <View style={styles.programs} testID="usage-programs">
        {programs.length === 0 ? (
          <Text style={{ color: t.c.muted, fontSize: 14 }}>No tokens this day</Text>
        ) : (
          programs.map((row) => (
            <View key={row.id} testID={`program-row-${row.id}`} style={styles.progRow} accessible accessibilityLabel={`${row.name} ${formatTokens(row.fresh)} fresh tokens`}>
              <ProgramLogo program={row.program} size={18} color={t.c.muted} />
              <Text numberOfLines={1} style={[styles.progName, { color: t.c.foreground }]}>{row.name}</Text>
              <View style={styles.progTrack}>
                <View testID={`program-bar-${row.id}`} style={[styles.progFill, { width: `${Math.max(2, row.share * 100)}%`, backgroundColor: t.c.muted }]} />
              </View>
              <Text style={[styles.progAmount, { color: t.c.foreground }]}>{formatTokens(row.fresh)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.limits} accessibilityLabel="Limits left">
        <View style={[styles.limitHeader, { borderBottomColor: t.c.border }]}>
          <Text accessibilityRole="header" style={[styles.limitTitle, { color: t.c.foreground }]}>Limits left</Text>
          <View style={styles.limitCols}>
            <Text style={[styles.limitColHead, { color: t.c.muted }]} numberOfLines={1}>5-hour</Text>
            <Text style={[styles.limitColHead, { color: t.c.muted }]} numberOfLines={1}>Weekly</Text>
          </View>
        </View>
        {limitRows.map((row, idx) => (
          <LimitRow key={row.id} id={row.id} name={row.name} program={row.program} q={row.q} last={idx === limitRows.length - 1} />
        ))}
      </View>

      {failed ? <Text style={{ color: t.c.dim, fontSize: 12 }}>Showing the last reading for {failed} machine{failed === 1 ? "" : "s"} that didn't answer.</Text> : null}
      {!at && <Busy color={t.c.idle} />}
    </ScrollView>
  );
}

/** Under the tree: the 14 days as small columns (today in the accent) and today's tokens on the right, kept uncluttered: the limits
 * are in the sheet, which a long press (with a haptic tick) opens. */
export function UsageStrip() {
  const t = useTheme();
  const { days, today } = useDays();
  const top = Math.max(1, ...days.map((d: any) => d.fresh));
  return (
    <Pressable onLongPress={openUsage} delayLongPress={350} accessibilityRole="button" accessibilityLabel="Usage strip" accessibilityHint="Long press for usage details"
      style={[styles.strip, { borderTopColor: t.c.lineSoft }]}>
      <View style={styles.cols}>
        {days.map((d: any, i: number) => (
          <View key={d.key} style={{ flex: 1, minHeight: 2, height: `${(d.fresh / top) * 100}%`, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: i === days.length - 1 ? t.c.accent : t.eink ? t.c.lineSoft : t.c.border }} />
        ))}
      </View>
      <View style={{ gap: 2, alignItems: "flex-end" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Icon name="coins" size={14} /><Text style={{ color: t.c.idle, fontSize: 13, fontWeight: "500" }}>Usage</Text></View>
        <Text style={{ color: t.c.idle, fontSize: 12 }} accessibilityLabel="Tokens today">{formatTokens(today?.fresh ?? 0)} today</Text>
      </View>
    </Pressable>
  );
}

function openUsage() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  router.push("/usage");
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  pane: { paddingHorizontal: 18, paddingTop: 20, paddingBottom: 24, gap: 22 },
  bar: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { fontSize: 18, fontWeight: "600", flex: 1 },
  ib: { width: 44, height: 44, marginRight: -10, alignItems: "center", justifyContent: "center" },
  headline: { gap: 2 },
  totalRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 },
  big: { fontSize: 34, fontWeight: "600", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  chartSection: { gap: 8 },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: CHART_HEIGHT },
  dayCol: { flex: 1, height: CHART_HEIGHT, justifyContent: "flex-end" },
  dayBar: { width: "100%", borderRadius: 3 },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  programs: { gap: 12, minHeight: 84 },
  progRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 20 },
  progName: { width: 98, maxWidth: "40%", flexShrink: 1, fontSize: 14 },
  progTrack: { flex: 1, minWidth: 24, height: 4 },
  progFill: { height: 4, borderRadius: 2 },
  progAmount: { minWidth: 48, fontSize: 14, textAlign: "right", fontVariant: ["tabular-nums"] },
  limits: {},
  limitHeader: { flexDirection: "row", alignItems: "baseline", gap: 14, paddingBottom: 8, borderBottomWidth: 1 },
  limitTitle: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "600" },
  limitCols: { flexDirection: "row", alignItems: "center", gap: 16, width: "52%", minWidth: 156, maxWidth: 192 },
  limitColHead: { flex: 1, fontSize: 12 },
  limitRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  limitName: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  limitNameText: { flexShrink: 1, fontSize: 14 },
  limitError: { flex: 1, fontSize: 13 },
  limitCell: { flex: 1, gap: 7 },
  limitVal: { fontSize: 14, fontVariant: ["tabular-nums"] },
  limitTrack: { height: 4, borderRadius: 2, overflow: "hidden" },
  limitFill: { height: 4, borderRadius: 2 },
  strip: { flexDirection: "row", alignItems: "flex-end", gap: 14, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1 },
  cols: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 4, height: 26 },
});
