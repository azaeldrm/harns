import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { pastCount } from "@harns/core/model/sidebar/past-sessions.js";
import { runningLogs } from "@/services/past-sessions";
import { useSessions, useTerminals, useUi } from "@/stores";
import { usePast } from "@/stores/past";
import { Icon, type IconName } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";

/**
 * Pinned under a tablet's machines, in place of the tab bar: Stats while it has no pane of its own (`stats`), Past
 * sessions, which covers the machines, and Settings at the very bottom.
 */
export function SidebarFoot({ stats }: { stats: boolean }) {
  const t = useTheme();
  const middle = useUi((s) => s.middle);
  const { setMiddle, setPast } = useUi.getState();
  return (
    <View testID="sidebar-foot" style={[styles.foot, { backgroundColor: t.c.background, borderTopColor: t.eink ? t.c.border : t.c.lineSoft }]}>
      {stats && <FootRow icon="gauge" label="Stats" selected={middle === "stats"} onPress={() => setMiddle("stats")} />}
      <PastRow onPress={() => setPast(true)} />
      <FootRow icon="settings" label="Settings" selected={middle === "settings"} onPress={() => setMiddle("settings")} />
    </View>
  );
}

/** Past sessions, with how many aren't running. */
function PastRow({ onPress }: { onPress: () => void }) {
  const kept = usePast((s) => s.kept);
  const byMachine = useTerminals((s) => s.byMachine);
  const count = useMemo(() => pastCount(kept, runningLogs(kept, byMachine, useSessions.getState().byKey)), [kept, byMachine]);
  return <FootRow icon="clock" label="Past sessions" count={count} opens onPress={onPress} />;
}

function FootRow({ icon, label, count = 0, opens, selected = false, onPress }: { icon: IconName; label: string; count?: number; opens?: boolean; selected?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: t.eink && selected ? t.c.foreground : "transparent" }, !t.eink && (selected || pressed) && { backgroundColor: t.c.selected }]}>
      <Icon name={icon} size={18} color={selected ? t.c.foreground : t.c.idle} />
      <Text numberOfLines={1} style={[styles.label, { color: selected ? t.c.foreground : t.c.muted }]}>{label}</Text>
      {count > 0 && <Text style={{ color: t.c.dim, fontSize: 12, fontVariant: ["tabular-nums"] }}>{String(count)}</Text>}
      {opens && <Icon name="chevron-right" size={14} color={t.c.dim} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  foot: { borderTopWidth: 1, paddingHorizontal: 8, paddingVertical: 6 },
  row: { height: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1 },
  label: { flex: 1, fontSize: 14, fontWeight: "500" },
});
