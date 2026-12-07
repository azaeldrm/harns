import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { HARNESSES, dailyUsage, formatTokens } from "@harns/core/model/token-usage.js";
import { rangeColor, seriesColor } from "@harns/core/model/tones.js";
import { refreshUsage } from "@/services/usage-controller";
import { bars, percentLeft, type Quota } from "@/services/usage";
import { useUsage } from "@/stores/usage";
import { Icon } from "@/ui/Icon";
import { ProgramLogo } from "@/ui/ProgramLogo";
import { useTheme } from "@/ui/theme";

const ORDER = HARNESSES.map((h: { id: string }) => h.id);

/** The 14 days (core's dailyUsage over every machine) and each harness's colour in this theme. */
function useDays() {
  const t = useTheme();
  const byMachine = useUsage((s) => s.byMachine);
  const days = useMemo(() => dailyUsage(byMachine, Date.now(), 14), [byMachine]);
  const colour = (id: string) => { const i = ORDER.indexOf(id); return seriesColor(t.c, HARNESSES[i]?.color, i); };
  return { days, colour, today: days.at(-1) };
}

/** A quota window: how much is used as a bar, and what's left. */
function QuotaLine({ label, left }: { label: string; left: number | null }) {
  const t = useTheme();
  const used = left == null ? 0 : (100 - left) / 100;
  return (
    <View style={styles.qline} accessibilityLabel={`${label} ${left == null ? "unknown" : `${left}% left`}`}>
      <Text style={{ color: t.c.idle, fontSize: 12.5, width: 52 }}>{label}</Text>
      <View style={[styles.qbar, { backgroundColor: t.c.tree }]}><View style={{ width: `${used * 100}%`, height: "100%", borderRadius: 3, backgroundColor: rangeColor(t.c, used) }} /></View>
      <Text style={{ color: t.c.foreground, fontSize: 12.5, width: 64, textAlign: "right" }}>{left == null ? "—" : `${left}% left`}</Text>
    </View>
  );
}

/** A model group a service counts apart (Antigravity's Claude and GPT models), as one small line: what's left of each. */
function AlsoLine({ g }: { g: NonNullable<Quota["also"]>[number] }) {
  const t = useTheme();
  const five = percentLeft(g.fiveHour), week = percentLeft(g.sevenDay);
  const left = [five != null && `5-hour ${five}%`, week != null && `weekly ${week}%`].filter(Boolean).join(" · ");
  return left ? <Text style={{ color: t.c.dim, fontSize: 11.5 }} accessibilityLabel={`${g.name}: ${left} left`}>{`${g.name}: ${left} left`}</Text> : null;
}

function QuotaCard({ name, program, q }: { name: string; program: "claude-code" | "codex" | "antigravity"; q?: Quota }) {
  const t = useTheme();
  return (
    <View style={[styles.qcard, { borderColor: t.c.border, backgroundColor: t.c.surface }]} accessibilityLabel={`${name} quota`}>
      <View style={styles.qhd}><ProgramLogo program={program} size={18} /><Text style={{ color: t.c.foreground, fontSize: 14, fontWeight: "500" }}>{name} quota</Text></View>
      {!q || q.error ? <Text style={{ color: t.c.idle, fontSize: 12.5 }}>{q?.error ?? "Reading…"}</Text> : (
        <>
          <QuotaLine label="5-hour" left={percentLeft(q.fiveHour)} />
          <QuotaLine label="Weekly" left={percentLeft(q.sevenDay)} />
          {q.also?.map((g) => <AlsoLine key={g.name} g={g} />)}
        </>
      )}
    </View>
  );
}

/** Usage as a sheet over the tree (long-press the strip): today's fresh tokens, 14 days of stacked bars by harness with
 * today outlined, and the quota cards; it rises to fit them and swipes down like the machine card. */
export function UsageSheet() {
  const t = useTheme();
  const { days, colour, today } = useDays();
  const quota = useUsage((s) => s.quota);
  const at = useUsage((s) => s.at);
  const errors = useUsage((s) => s.errors);
  useEffect(() => { if (!at || Date.now() - at > 60_000) void refreshUsage(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = bars(days, ORDER);
  const used = new Set(days.flatMap((d: any) => Object.keys(d.harnesses)));
  const failed = Object.keys(errors).length;
  return (
    <ScrollView style={[styles.sheet, { backgroundColor: t.c.raised }]} contentContainerStyle={styles.pane} accessibilityLabel="Usage">
      <View style={styles.bar}>
        <Text style={{ color: t.c.foreground, fontSize: 18, fontWeight: "600", flex: 1 }}>Usage</Text>
        <Pressable onPress={() => void refreshUsage()} accessibilityLabel="Refresh usage" style={styles.ib}><Icon name="restart" size={20} /></Pressable>
      </View>
      <Text style={{ color: t.c.idle, fontSize: 12.5 }}>Today, every machine</Text>
      <Text style={[styles.big, { color: t.c.foreground }]} accessibilityLabel="Today's tokens">
        {formatTokens(today?.fresh ?? 0)} <Text style={{ fontSize: 14, fontWeight: "400", color: t.c.idle }}>fresh tokens</Text>
      </Text>
      <View style={styles.stack} accessible accessibilityLabel="Last 14 days">
        {cols.map((c) => (
          <View key={c.key} testID={`bar-${c.key}`} accessibilityLabel={`${c.key} ${formatTokens(c.total)}`} style={styles.col}>
            {c.parts.map((p) => <View key={p.harness} testID={`part-${c.key}-${p.harness}`} style={{ height: `${p.share * 100}%`, backgroundColor: colour(p.harness), borderRadius: 2 }} />)}
            {/* today's outline wraps its own bar (the design), not the column's full height */}
            {c.today && (
              <View testID="bar-today" pointerEvents="none"
                style={[styles.todayRing, { height: `${Math.min(1, c.parts.reduce((n, p) => n + p.share, 0)) * 100}%`, borderColor: t.c.accent }]} />
            )}
          </View>
        ))}
      </View>
      <View style={styles.legend}>
        {HARNESSES.filter((h: any) => used.has(h.id)).map((h: any) => (
          <View key={h.id} style={styles.li}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colour(h.id) }} /><Text style={{ color: t.c.idle, fontSize: 11.5 }}>{h.name}</Text></View>
        ))}
      </View>
      <QuotaCard name="Claude Code" program="claude-code" q={quota.Claude} />
      <QuotaCard name="Codex" program="codex" q={quota.Codex} />
      {/* only where a machine has agy: "Not installed" (or no reading yet) shows no card */}
      {quota.Antigravity && quota.Antigravity.error !== "Not installed" && <QuotaCard name="Antigravity" program="antigravity" q={quota.Antigravity} />}
      {failed ? <Text style={{ color: t.c.dim, fontSize: 12, marginTop: 12 }}>Showing the last reading for {failed} machine{failed === 1 ? "" : "s"} that didn't answer.</Text> : null}
      {!at && <ActivityIndicator color={t.c.idle} style={{ marginTop: 16 }} />}
    </ScrollView>
  );
}

/** Under the tree: today's tokens, the 14 days as small columns (today in the accent), and both quotas at a glance;
 * a long press (with a haptic tick) opens the full reading as a sheet. */
export function UsageStrip() {
  const t = useTheme();
  const { days, today } = useDays();
  const quota = useUsage((s) => s.quota);
  const top = Math.max(1, ...days.map((d: any) => d.fresh));
  const fiveHourLeft = (x?: Quota) => (x && !x.error ? percentLeft(x.fiveHour) : null);
  return (
    <Pressable onLongPress={openUsage} delayLongPress={350} accessibilityRole="button" accessibilityLabel="Usage strip" accessibilityHint="Long press for usage details"
      style={[styles.strip, { borderTopColor: t.c.lineSoft }]}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Icon name="coins" size={14} /><Text style={{ color: t.c.idle, fontSize: 13, fontWeight: "500" }}>Usage</Text></View>
        <Text style={{ color: t.c.idle, fontSize: 12 }} accessibilityLabel="Tokens today">{formatTokens(today?.fresh ?? 0)} today</Text>
      </View>
      <View style={styles.cols}>
        {days.map((d: any, i: number) => (
          <View key={d.key} style={{ flex: 1, minHeight: 2, height: `${(d.fresh / top) * 100}%`, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: i === days.length - 1 ? t.c.accent : t.c.border }} />
        ))}
      </View>
      <View style={{ gap: 6 }}>
        {(["Claude", "Codex"] as const).map((k) => {
          const left = fiveHourLeft(quota[k]);
          return (
            <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityLabel={`${k} ${left == null ? "quota unknown" : `${left}% left`}`}>
              <ProgramLogo program={k === "Claude" ? "claude-code" : "codex"} size={14} />
              <View style={{ width: 44, height: 4, borderRadius: 2, backgroundColor: t.c.tree, overflow: "hidden" }}>
                <View style={{ width: `${left ?? 0}%`, height: "100%", backgroundColor: rangeColor(t.c, 1 - (left ?? 100) / 100) }} />
              </View>
            </View>
          );
        })}
      </View>
    </Pressable>
  );
}

function openUsage() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  router.push("/usage");
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 8 },
  bar: { height: 48, flexDirection: "row", alignItems: "center" },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  pane: { paddingHorizontal: 18, paddingBottom: 24 },
  big: { fontSize: 34, fontWeight: "600", letterSpacing: -0.6 },
  stack: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 150, marginTop: 14, marginBottom: 6 },
  col: { flex: 1, height: "100%", flexDirection: "column-reverse", gap: 1 },
  todayRing: { position: "absolute", left: -3, right: -3, bottom: -3, marginTop: -3, borderWidth: 1, borderRadius: 4, minHeight: 8 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  li: { flexDirection: "row", alignItems: "center", gap: 5 },
  qcard: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1 },
  qhd: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 2 },
  qline: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  qbar: { flex: 1, height: 5, borderRadius: 3, overflow: "hidden" },
  strip: { flexDirection: "row", alignItems: "flex-end", gap: 14, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1 },
  cols: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 4, height: 26 },
});
