import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { agentView } from "@harns/core/model/agents.js";
import { actionOf, menuItems } from "@harns/core/model/agent-menu.js";
import { age } from "@harns/core/model/time.js";
import * as Clipboard from "expo-clipboard";
import { views } from "@/ui/terminal/views";
import { agentActions } from "@/services/agent-actions";
import { refreshPast } from "@/services/past-controller";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";
import { AgentIcon } from "@/ui/tree/marks";
import type { Program } from "@/ui/ProgramLogo";

/** How long it has been in its state: "<1m", "5m", "3h", "2d" (core's age, as the desktop). */
const since = (ms?: number | null) => (ms ? age(Date.now() - ms) : "");

/** What the phone leaves out of the desktop's agent menu. */
export const PHONE_WITHOUT = ["peek", "message"];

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
  // the desktop's right-click menu (core/model/agent-menu.js), less what the phone can't offer: peek, and a message
  // box of its own (its chat is where it messages). The phone renames by label, so any agent can be renamed.
  const folder = v.cwd || null;
  const shell = !v.program; // a plain terminal: its own short menu
  const groups = menuItems({ sub: Boolean(term.parent), shell, pinned: v.pinned, folder, canRename: true, without: PHONE_WITHOUT });
  const open = (view: "chat" | "terminal") => () => {
    views.set(`${machine}/${address}`, view);
    router.replace({ pathname: "/agent/[machine]/[address]", params: { machine, address } });
  };
  const doIt: Record<string, () => void> = {
    chat: open("chat"),
    terminal: open("terminal"),
    interrupt: run(act?.interrupt),
    pin: run(() => act!.pin(!v.pinned)),
    rename: () => setRenaming(v.title),
    copy: run(() => Clipboard.setStringAsync(folder ?? "")),
    new: () => router.replace({ pathname: "/new", params: { machine, ...(folder ? { folder } : {}) } }),
    close: () => {
      const plan = actionOf("close", { address, name: v.title, shell }, {}) as { confirm?: { title: string; detail: string } };
      Alert.alert(plan.confirm?.title ?? `Close ${v.title}?`, plan.confirm?.detail ?? "", [
        { text: "Cancel", style: "cancel" }, { text: "Close", style: "destructive", onPress: run(async () => {
          await act?.close(useTerminals.getState().byMachine[machine]?.terminals ?? {});
          void refreshPast(machine); // it lists under Past now it isn't running
        }) }]);
    },
  };
  const rows = groups.map((g: any[]) => g.filter((it) => doIt[it.id]).map((it) => ({ id: it.id, icon: it.glyph as IconName, label: String(it.label).replace(/…$/, ""), danger: Boolean(it.danger), onPress: doIt[it.id] })));
  const kv: [string, string][] = [
    ["Status", shell ? `Running ${v.title}` : `${v.state === "blocked" ? "Needs you" : v.state[0].toUpperCase() + v.state.slice(1)}${term.status_ms ? ` · ${since(term.status_ms)}` : ""} · turn ${v.turn}`],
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
      ) : rows.map((g: any[], i: number) => (
        <View key={i} style={i > 0 ? [styles.group, { borderTopColor: t.c.lineSoft }] : undefined}>
          {g.map((r) => (
            <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={r.label} onPress={r.onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.c.selected }]}>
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
  sheet: { flex: 1, paddingTop: 16 },
  card: { margin: 16, marginTop: 0, padding: 14, borderRadius: 14, borderWidth: 1, gap: 7 },
  hd: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 },
  kv: { flexDirection: "row" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
  group: { borderTopWidth: 1, marginTop: 4, paddingTop: 4 },
  rename: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  input: { flex: 1, height: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  save: { height: 44, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
