import { router, useLocalSearchParams } from "expo-router";
import { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { agentView } from "@harns/core/model/agents.js";
import { age } from "@harns/core/model/time.js";
import { useMachines, useTerminals } from "@/stores";
import { Icon } from "@/ui/Icon";
import { PaneSheetScroll } from "@/ui/PaneSheet";
import { agentMenu, renameAgent } from "@/ui/agent-menu";
import { useTheme } from "@/ui/theme";
import { ScrollView } from "@/ui/still";
import { AgentIcon } from "@/ui/tree/marks";
import type { Program } from "@/ui/ProgramLogo";

/** How long it has been in its state: "<1m", "5m", "3h", "2d" (core's age, as the desktop). */
const since = (ms?: number | null) => (ms ? age(Date.now() - ms) : "");

export { PHONE_WITHOUT } from "@/ui/agent-menu";

/** Long-press an agent: its card (status, space, folder, branch) and what you can do to it. Opens as a native sheet on phones and inside `PaneSheet` in the middle pane on tablets. */
export function AgentActionsSheet({
  machine: machineProp,
  address: addressProp,
  onClose,
  inPane,
}: {
  machine?: string;
  address?: string;
  onClose?: () => void;
  inPane?: boolean;
} = {}) {
  const t = useTheme();
  const params = useLocalSearchParams<{ machine: string; address: string }>();
  const machine = machineProp ?? params.machine;
  const address = addressProp ?? params.address;
  const reportScroll = useContext(PaneSheetScroll);
  const pane = inPane ?? Boolean(reportScroll);
  const close = onClose ?? (() => router.back());
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const term = useTerminals((s) => s.byMachine[machine]?.terminals?.[address]);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (!term || !m) return <View style={[styles.sheet, pane && styles.inPaneSheet, styles.gone, { backgroundColor: t.c.raised }]}><Text style={{ color: t.c.idle }}>This agent is gone.</Text></View>;
  const v = agentView(term);
  const shell = !v.program;
  const rows = agentMenu(machine, address, term, { done: close, rename: setRenaming });
  const kv: [string, string][] = [
    ["Status", shell ? `Running ${v.title}` : `${v.state === "blocked" ? "Needs you" : v.state[0].toUpperCase() + v.state.slice(1)}${term.status_ms ? ` · ${since(term.status_ms)}` : ""} · turn ${v.turn}`],
    ["Space", term.labels?.where ?? term.labels?.["herdr.space"] ?? "—"],
    ["Folder", v.cwd || "~"],
    ["Machine", m.name],
  ];
  return (
    <ScrollView
      style={[styles.sheet, pane && styles.inPaneSheet, { backgroundColor: t.c.raised }]}
      contentContainerStyle={pane ? { paddingBottom: 24 } : undefined}
      onScroll={reportScroll ? (e) => reportScroll(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={reportScroll ? 16 : undefined}
      accessibilityLabel="Agent actions"
    >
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
          <Pressable accessibilityLabel="Save name" onPress={async () => { await renameAgent(machine, address, renaming); close(); }} style={[styles.save, { backgroundColor: t.c.accent }]}><Text style={{ color: t.c.onAccent }}>Save</Text></Pressable>
        </View>
      ) : rows.map((g: any[], i: number) => (
        <View key={i} style={i > 0 ? [styles.group, { borderTopColor: t.c.lineSoft }] : undefined}>
          {g.map((r) => (
            <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={r.label} onPress={r.onPress} style={({ pressed }) => [styles.row, pressed && !t.eink && { backgroundColor: t.c.selected }]}>
              <Icon name={r.icon} size={20} color={r.danger ? t.c.blocked : t.c.idle} />
              <Text style={{ color: r.danger ? t.c.blocked : t.c.foreground, fontSize: 15 }}>{r.label}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 16, paddingBottom: 24 },
  inPaneSheet: { flexGrow: 0, flexShrink: 1, paddingTop: 6, paddingBottom: 0 },
  gone: { paddingHorizontal: 20, paddingBottom: 24 },
  card: { margin: 16, marginTop: 0, padding: 14, borderRadius: 14, borderWidth: 1, gap: 7 },
  hd: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 },
  kv: { flexDirection: "row" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
  group: { borderTopWidth: 1, marginTop: 4, paddingTop: 4 },
  rename: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  input: { flex: 1, height: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  save: { height: 44, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
