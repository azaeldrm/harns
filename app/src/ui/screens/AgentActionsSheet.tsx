import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { agentView } from "@harns/core/model/agents.js";
import { agentActions } from "@/services/agent-actions";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";
import { AgentIcon } from "@/ui/tree/marks";
import type { Program } from "@/ui/ProgramLogo";

const since = (ms?: number | null) => {
  if (!ms) return "";
  const m = Math.floor((Date.now() - ms) / 60000);
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};

/** Long-press an agent: its card (status, space, folder, branch) and what you can do to it. */
export function AgentActionsSheet() {
  const t = useTheme();
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const term = useTerminals((s) => s.byMachine[machine]?.terminals?.[address]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const conn = links.service(machine)?.conn;
  if (!term || !m) return <View style={[styles.sheet, { backgroundColor: t.c.raised }]}><Text style={{ color: t.c.idle }}>This agent is gone.</Text></View>;
  const v = agentView(term);
  const act = conn ? agentActions(conn, address) : null;
  const run = (fn?: () => Promise<unknown>) => async () => { await fn?.().catch(() => {}); router.back(); };
  const rows: { icon: IconName; label: string; onPress: () => void; danger?: boolean }[] = [
    { icon: "message", label: "Message", onPress: () => router.replace({ pathname: "/agent/[machine]/[address]", params: { machine, address } }) },
    { icon: "stop", label: "Interrupt", onPress: run(act?.interrupt) },
    { icon: v.pinned ? "pin-off" : "pin", label: v.pinned ? "Unpin" : "Pin to top", onPress: run(() => act!.pin(!v.pinned)) },
    { icon: "square-pen", label: "Rename", onPress: () => setRenaming(v.title) },
    { icon: "x", label: "Close session", danger: true, onPress: () => Alert.alert(`Close ${v.title}?`, "This ends the agent's program on its machine.", [
      { text: "Cancel", style: "cancel" }, { text: "Close", style: "destructive", onPress: run(act?.close) }]) },
  ];
  const kv: [string, string][] = [
    ["Status", `${v.state === "blocked" ? "Needs you" : v.state[0].toUpperCase() + v.state.slice(1)}${term.status_ms ? ` · ${since(term.status_ms)}` : ""} · turn ${v.turn}`],
    ["Space", term.labels?.where ?? term.labels?.["herdr.space"] ?? "—"],
    ["Folder", v.cwd || "~"],
    ["Machine", m.name],
  ];
  return (
    <ScrollView style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Agent actions">
      <View style={[styles.card, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <View style={styles.hd}>
          <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine}/${address}`} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.c.foreground, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>{v.title}</Text>
            <Text style={{ color: t.c.idle, fontSize: 12 }}>{v.program ?? "terminal"} · {m.name}</Text>
          </View>
        </View>
        {kv.map(([k, val]) => (
          <View key={k} style={styles.kv}>
            <Text style={{ color: t.c.idle, width: 76, fontSize: 13 }}>{k}</Text>
            <Text style={{ color: k === "Status" ? t.c.working : t.c.foreground, fontSize: 13, flex: 1 }} numberOfLines={1}>{val}</Text>
          </View>
        ))}
      </View>
      {renaming != null ? (
        <View style={styles.rename}>
          <TextInput accessibilityLabel="New name" value={renaming} onChangeText={setRenaming} autoFocus style={[styles.input, { color: t.c.foreground, borderColor: t.c.border }]} />
          <Pressable accessibilityLabel="Save name" onPress={run(() => act!.rename(renaming))} style={[styles.save, { backgroundColor: t.c.accent }]}><Text style={{ color: t.c.onAccent }}>Save</Text></Pressable>
        </View>
      ) : rows.map((r) => (
        <Pressable key={r.label} accessibilityRole="button" accessibilityLabel={r.label} onPress={r.onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.c.selected }]}>
          <Icon name={r.icon} size={20} color={r.danger ? t.c.blocked : t.c.idle} />
          <Text style={{ color: r.danger ? t.c.blocked : t.c.foreground, fontSize: 15 }}>{r.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 16 },
  card: { margin: 16, marginTop: 0, padding: 14, borderRadius: 14, borderWidth: 1, gap: 7 },
  hd: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 },
  kv: { flexDirection: "row" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
  rename: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  input: { flex: 1, height: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  save: { height: 44, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
