import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import Svg, { Circle } from "react-native-svg";
import { rangeColor } from "@harns/core/model/tones.js";
import { links } from "@/services/links";
import { readStats, type Stats } from "@/services/machine-stats";
import { useMachines } from "@/stores";
import { ContextBar } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

/** A machine's card: CPU, RAM and each GPU as rings, disks as bars, and starting an agent or terminal there. */
export function MachineCardSheet() {
  const t = useTheme();
  const { machine } = useLocalSearchParams<{ machine: string }>();
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    let live = true;
    const tick = () => { const conn = links.service(machine)?.conn; if (conn) readStats(conn).then((s) => live && setStats(s)).catch(() => {}); };
    tick();
    const id = setInterval(tick, 5000);
    return () => { live = false; clearInterval(id); };
  }, [machine]);
  const rings: [string, number | null][] = stats ? [["CPU", stats.cpu], ["RAM", stats.memory], ...stats.gpus.map((g, i) => [`GPU ${i + 1}`, g.load] as [string, number])] : [];
  const gb = (b: number) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : `${Math.round(b / 1e9)} GB`);
  return (
    <ScrollView style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Machine card">
      <View style={[styles.card, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <View style={styles.hd}>
          <View style={[styles.disc, { backgroundColor: t.c.hover }]}><Icon name="server" size={16} /></View>
          <View><Text style={{ color: t.c.foreground, fontSize: 16, fontWeight: "600" }}>{m?.name}</Text>
            <Text style={{ color: t.c.idle, fontSize: 12 }}>{stats?.system || "…"}</Text></View>
        </View>
        <View style={styles.rings}>
          {rings.map(([label, v]) => <Ring key={label} label={label} value={v} />)}
        </View>
        {stats?.disks.map((d) => (
          <View key={d.mount} style={styles.disk} accessibilityLabel={`disk ${d.mount}`}>
            <Icon name="hard-drive" size={15} />
            <Text style={{ color: t.c.idle, fontSize: 12.5, width: 90 }} numberOfLines={1}>{d.mount}</Text>
            <ContextBar used={(100 * d.used) / d.size} width={110} height={4} />
            <Text style={{ color: t.c.idle, fontSize: 12 }}>{gb(d.used)} / {gb(d.size)}</Text>
          </View>
        ))}
      </View>
      <Pressable accessibilityLabel="New agent here" onPress={() => router.replace({ pathname: "/new", params: { machine } })} style={styles.row}>
        <Icon name="bot-small" size={20} /><Text style={{ color: t.c.foreground, fontSize: 15 }}>New agent here</Text>
      </Pressable>
    </ScrollView>
  );

  function Ring({ label, value }: { label: string; value: number | null }) {
    const r = 24, c = 2 * Math.PI * r, share = Math.max(0, Math.min(1, (value ?? 0) / 100));
    return (
      <View style={styles.ring} accessibilityLabel={`${label} ${value == null ? "unknown" : Math.round(value) + "%"}`}>
        <Svg width={54} height={54} viewBox="0 0 60 60" style={{ transform: [{ rotate: "-90deg" }] }}>
          <Circle cx={30} cy={30} r={r} stroke={t.c.border} strokeWidth={5} fill="none" />
          <Circle cx={30} cy={30} r={r} stroke={rangeColor(t.c, share)} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${c}`} strokeDashoffset={c * (1 - share)} />
        </Svg>
        <Text style={[styles.ringValue, { color: t.c.foreground }]}>{value == null ? "–" : `${Math.round(value)}%`}</Text>
        <Text style={{ color: t.c.idle, fontSize: 11.5 }}>{label}</Text>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 16 },
  card: { margin: 16, marginTop: 0, padding: 14, borderRadius: 14, borderWidth: 1, gap: 8 },
  hd: { flexDirection: "row", alignItems: "center", gap: 12 },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  rings: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginVertical: 6 },
  ring: { alignItems: "center", gap: 4 },
  ringValue: { position: "absolute", top: 19, fontSize: 13, fontWeight: "600" },
  disk: { flexDirection: "row", alignItems: "center", gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
});
