import { router } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { machineRows } from "@harns/core/model/agents.js";
import { tree } from "@harns/core/model/terminals.js";
import type { Machine, MachineState } from "@/stores/machines";
import type { TerminalsState } from "@/services/machine-service";
import { Icon } from "../Icon";
import { ProgramLogo, type Program } from "../ProgramLogo";
import { useTheme } from "../theme";
import { MACHINE_LINE, SubTreeLines, TreeLine } from "../TreeLines";
import { AgentIcon, StatusMark } from "./marks";

type Row = ReturnType<typeof machineRows>[number];

/** One machine and its agents, sub-agents and terminals, hung from the machine's icon as harns's Tree style draws them. */
export function MachineSection({ machine, state, terminals, branches }: { machine: Machine; state?: { state: MachineState; detail?: string }; terminals?: TerminalsState; branches?: Record<string, string> }) {
  const t = useTheme();
  const rows = useMemo(() => (terminals ? machineRows(tree(terminals)) : []), [terminals]);
  const s = state?.state ?? "connecting";
  const note = s === "offline" || s === "incompatible" ? (s === "incompatible" ? "hc version not supported" : "Offline") : s === "connecting" && !terminals ? "Connecting…" : rows.length ? null : "No agents";
  const hangs = rows.length > 0;
  return (
    <View style={[styles.machine, (s === "offline" || s === "incompatible") && { opacity: 0.55 }]} accessibilityLabel={`machine ${machine.name}`}>
      <View style={styles.mrow}>
        {hangs && <View style={[styles.stem, { backgroundColor: t.c.tree }]} />}
        <Pressable onPress={() => router.push({ pathname: "/machine-card", params: { machine: machine.id } })} style={styles.mname} accessibilityLabel={`${machine.name} details`}>
          <View style={[styles.disc, { backgroundColor: t.c.hover }]}><Icon name="server" size={16} /></View>
          <Text style={[styles.name, { color: t.c.foreground, fontFamily: t.font.uiSemibold }]}>{machine.name}</Text>
          {s === "connecting" && <ActivityIndicator size="small" color={t.c.idle} />}
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityLabel={`New agent on ${machine.name}`} onPress={() => router.push({ pathname: "/new", params: { machine: machine.id } })} style={styles.ib}>
          <Icon name="plus" size={20} />
        </Pressable>
      </View>
      {note && <Text style={[styles.note, { color: t.c.dim }]}>{note}</Text>}
      {rows.map((r: Row, i: number) => (
        <Hang key={r.view.address} last={i === rows.length - 1} elbowAt={r.kind === "terminal" ? 18 : 20}>
          {r.kind === "agent" ? <AgentCard machine={machine} row={r} branch={branches?.[r.view.cwd]} />
            : r.kind === "sub" ? <SubRow machine={machine} row={r} />
            : <TerminalRow machine={machine} row={r} />}
        </Hang>
      ))}
    </View>
  );
}

/** A row hung from the machine's line: the line goes on down unless it's the last, and curves into the row. */
function Hang({ last, elbowAt, children }: { last: boolean; elbowAt: number; children: React.ReactNode }) {
  return (
    <View style={styles.hang}>
      <TreeLine x={MACHINE_LINE.x} elbowAt={elbowAt} down={!last} elbow reach={MACHINE_LINE.reach} />
      {children}
    </View>
  );
}

function open(machine: Machine, address: string) {
  router.push({ pathname: "/agent/[machine]/[address]", params: { machine: machine.id, address } });
}
function actions(machine: Machine, address: string) {
  router.push({ pathname: "/agent-actions", params: { machine: machine.id, address } });
}

function AgentCard({ machine, row, branch }: { machine: Machine; row: Row; branch?: string }) {
  const t = useTheme();
  const v = row.view;
  return (
    <Pressable onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} delayLongPress={350}
      accessibilityLabel={`agent ${v.title}`} style={({ pressed }) => [styles.card, pressed && { backgroundColor: t.c.hover }]}>
      <View style={styles.cardTop}>
        <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} />
        <Text numberOfLines={1} style={[styles.title, { color: t.c.foreground, fontFamily: t.font.ui }]}>{v.title}</Text>
        <StatusMark state={v.state} />
      </View>
      <View style={styles.meta}>
        <View style={{ width: 24 }} />
        {t.name === "mono" && v.program && <ProgramLogo program={v.program as Program} size={13} color={t.c.dim} />}
        <Icon name="folder" size={13} /><Text style={[styles.metaText, { color: t.c.idle }]} numberOfLines={1}>{v.folder}</Text>
        {branch ? <><Icon name="branch" size={13} /><Text style={[styles.metaText, { color: t.c.idle }]} numberOfLines={1}>{branch}</Text></> : null}
        {v.pinned ? <Icon name="pin" size={12} /> : null}
      </View>
    </Pressable>
  );
}

function SubRow({ machine, row }: { machine: Machine; row: Row }) {
  const t = useTheme();
  const v = row.view;
  const n = row.marks.length;
  return (
    <Pressable onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} accessibilityLabel={`sub-agent ${v.title}`}
      style={({ pressed }) => [styles.sub, { paddingLeft: 13 + 23 * n }, pressed && { backgroundColor: t.c.hover }]}>
      <SubTreeLines marks={row.marks} />
      <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} size={18} />
      <Text numberOfLines={1} style={[styles.subName, { color: t.name === "mono" && v.state === "working" ? t.c.working : t.c.idle, fontFamily: t.font.ui }]}>{v.title}</Text>
      <StatusMark state={v.state} />
    </Pressable>
  );
}

function TerminalRow({ machine, row }: { machine: Machine; row: Row }) {
  const t = useTheme();
  const v = row.view;
  return (
    <Pressable onPress={() => open(machine, v.address)} accessibilityLabel={`terminal ${v.title}`} style={styles.term}>
      <Icon name="terminal" size={18} />
      <Text style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 12.5 }}>{v.title}</Text>
      <Text style={{ color: t.c.idle, fontSize: 13 }}>{v.folder}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  machine: { paddingTop: 4, paddingBottom: 10 },
  mrow: { height: 48, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 6, marginBottom: 2 },
  stem: { position: "absolute", left: 32, top: 24, bottom: -2, width: 1 },
  mname: { flexDirection: "row", alignItems: "center", gap: 12 },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 14 },
  ib: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  note: { paddingLeft: 60, paddingBottom: 6, fontSize: 12.5 },
  hang: { paddingLeft: 46, paddingRight: 10, paddingBottom: 2 },
  card: { paddingVertical: 8, paddingLeft: 8, paddingRight: 10, borderRadius: 8, borderLeftWidth: 2, borderLeftColor: "transparent" },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { flex: 1, fontSize: 14.5 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  metaText: { fontSize: 12, flexShrink: 1 },
  sub: { height: 34, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 10, borderRadius: 8 },
  subName: { flex: 1, fontSize: 13.5 },
  term: { height: 36, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 10 },
});
