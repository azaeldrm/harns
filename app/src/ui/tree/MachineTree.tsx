import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { createContext, memo, useContext, useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { machineRows, topStatus } from "@harns/core/model/agents.js";
import { tree } from "@harns/core/model/terminals.js";
import type { Machine, MachineState } from "@/stores/machines";
import type { TerminalsState } from "@/services/machine-service";
import { Icon } from "../Icon";
import { ProgramLogo, type Program } from "../ProgramLogo";
import { useTheme } from "../theme";
import { MACHINE_LINE, SubTreeLines, TreeLine, markLine, subIconLeft } from "../TreeLines";
import { AgentIcon, StatusMark } from "./marks";
import { useSettings, useUi } from "@/stores";
import { rangeColor } from "@harns/core/model/tones.js";
import { useContextUse } from "./context";

type Row = ReturnType<typeof machineRows>[number];

/** One machine and its agents, sub-agents and terminals, hung from the machine's icon as harns's Tree style draws them. */
export const MachineSection = memo(function MachineSection({ machine, state, terminals, branches }: { machine: Machine; state?: { state: MachineState; detail?: string }; terminals?: TerminalsState; branches?: Record<string, string> }) {
  const t = useTheme();
  const rows = useMemo(() => (terminals ? machineRows(tree(terminals)) : []), [terminals]);
  const context = useContextUse(machine.id);
  const selected = useUi((st) => st.selected);
  const s = state?.state ?? "connecting";
  const note = s === "offline" || s === "incompatible" ? (s === "incompatible" ? "hc version not supported" : "Offline") : s === "connecting" && !terminals ? "Connecting…" : rows.length ? null : "No agents";
  const folded = useUi((st) => Boolean(st.folded[machine.id]));
  const hangs = rows.length > 0 && !folded;
  const agents = rows.filter((r: Row) => r.kind !== "terminal").length;
  const top = folded ? topStatus(rows) : null;
  const details = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    router.push({ pathname: "/machine-card", params: { machine: machine.id } });
  };
  return (
    <View style={[styles.machine, (s === "offline" || s === "incompatible") && { opacity: 0.55 }]} accessibilityLabel={`machine ${machine.name}`}>
      <View style={styles.mrow}>
        {hangs && <View style={[styles.stem, { backgroundColor: t.c.tree }]} />}
        {/* tap folds the machine's agents (as the desktop), long press opens its details */}
        <Pressable onPress={() => useUi.getState().toggleFold(machine.id)} onLongPress={details} delayLongPress={350} style={styles.mname}
          accessibilityRole="button" accessibilityLabel={machine.name} accessibilityState={{ expanded: !folded }} accessibilityHint="Tap to fold its agents, long press for its details">
          <View style={[styles.disc, { backgroundColor: t.c.hover }]}><Icon name="server" size={16} /></View>
          <Text style={[styles.name, { color: t.c.foreground, fontWeight: "600" }]}>{machine.name}</Text>
          <Icon name={folded ? "chevron-right" : "chevron-down"} size={14} color={t.c.dim} />
          {folded && rows.length > 0 && (
            <View style={styles.count} accessibilityLabel={`${agents} agent${agents === 1 ? "" : "s"}`}>
              <Icon name="bot" size={13} color={t.c.dim} />
              <Text style={{ color: t.c.dim, fontSize: 12, fontWeight: "500" }}>{agents}</Text>
            </View>
          )}
          {top && <StatusMark state={top} />}
          {s === "connecting" && <ActivityIndicator size="small" color={t.c.idle} />}
        </Pressable>
        <Pressable accessibilityLabel={`New agent on ${machine.name}`} onPress={() => router.push({ pathname: "/new", params: { machine: machine.id } })} style={styles.ib}>
          <Icon name="plus" size={20} />
        </Pressable>
      </View>
      {note && <Text style={[styles.note, { color: t.c.dim }]}>{note}</Text>}
      {!folded && rows.map((r: Row, i: number) => (
        <Hang key={r.view.address} line={markLine(r.trunk)} elbowAt={r.kind === "terminal" ? 18 : 20} tight={r.kind === "sub"}>
          {r.kind === "agent" ? <AgentCard machine={machine} row={r} branch={branches?.[r.view.cwd]} context={context?.[r.view.address]} selected={selected === `${machine.id}/${r.view.address}`} />
            : r.kind === "sub" ? <SubRow machine={machine} row={r} selected={selected === `${machine.id}/${r.view.address}`} />
            : <TerminalRow machine={machine} row={r} />}
        </Hang>
      ))}
    </View>
  );
});

/**
 * A row hung from the machine's line (its `trunk` mark from core says how). Sub-agent rows sit back to back (`tight`),
 * as the desktop's do, so their lines run on unbroken from row to row.
 */
function Hang({ line, elbowAt, tight, children }: { line: { down: boolean; elbow: boolean }; elbowAt: number; tight?: boolean; children: React.ReactNode }) {
  return (
    <View style={[styles.hang, tight && { paddingBottom: 0 }]}>
      <TreeLine x={MACHINE_LINE.x} elbowAt={elbowAt} down={line.down} elbow={line.elbow} reach={MACHINE_LINE.reach} />
      {children}
    </View>
  );
}

function pushAgent(machine: Machine, address: string) {
  useUi.getState().select(`${machine.id}/${address}`); // back on the tree, the last chat opened stays selected
  router.push({ pathname: "/agent/[machine]/[address]", params: { machine: machine.id, address } });
}
/** How a tap on an agent opens it: pushed from the home screen; the drawer in a conversation swaps to it instead. */
export const TreeOpen = createContext<(machine: Machine, address: string) => void>(pushAgent);
const useOpen = () => useContext(TreeOpen);
function actions(machine: Machine, address: string) {
  router.push({ pathname: "/agent-actions", params: { machine: machine.id, address } });
}

/** Whether a row's props changed in a way it shows (hc events touch many fields a row doesn't draw). */
const sameRow = (a: { row: Row }, b: { row: Row }) => {
  const x = a.row.view, y = b.row.view;
  return x.address === y.address && x.title === y.title && x.state === y.state && x.folder === y.folder && x.program === y.program
    && x.pinned === y.pinned && a.row.marks?.join() === b.row.marks?.join();
};

/**
 * The context, as the desktop's bar under an agent's title, as Settings › Context bar reads it: a short track filled to
 * the share used, or (health) drained to what's left in the theme's range colour.
 */
function ContextBar({ percent }: { percent?: number }) {
  const t = useTheme();
  const health = useSettings((s) => s.contextBar) === "health";
  const label = percent == null ? undefined : health ? `context ${Math.round(100 - percent)}% left` : `context ${Math.round(percent)}% used`;
  return (
    <View style={[styles.ctx, { backgroundColor: t.c.tree }]} accessibilityLabel={label}>
      {percent != null && <View style={{ width: `${Math.max(6, health ? 100 - percent : percent)}%`, height: "100%", borderRadius: 2,
        backgroundColor: health ? rangeColor(t.c, percent / 100) : t.c.foreground }} />}
    </View>
  );
}

const AgentCard = memo(function AgentCard({ machine, row, branch, context, selected }: { machine: Machine; row: Row; branch?: string; context?: number; selected: boolean }) {
  const t = useTheme();
  const open = useOpen();
  const v = row.view;
  const lit = selected || v.state === "working" || v.state === "blocked";
  return (
    <Pressable onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} delayLongPress={350}
      accessibilityLabel={`agent ${v.title}`} accessibilityState={{ selected }}
      style={({ pressed }) => [styles.card, selected && { backgroundColor: t.c.selected, borderLeftColor: t.c.foreground }, pressed && { backgroundColor: t.c.hover }]}>
      <View style={styles.cardTop}>
        <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} selected={selected} />
        <Text numberOfLines={1} style={[styles.title, { color: lit ? t.c.foreground : t.c.idle, fontFamily: t.font.ui }]}>{v.title}</Text>
        {(v.state === "blocked" || v.state === "done") && <StatusMark state={v.state} />}
      </View>
      {/* as the desktop: the bar in the icon's column, under it; the folder and branch start where the title does */}
      <View style={styles.meta}>
        <View style={styles.barCol}>{context != null && <ContextBar percent={context} />}</View>
        <View style={styles.where}>
          {t.name === "mono" && v.program && <ProgramLogo program={v.program as Program} size={14} color={t.c.idle} />}
          <View style={styles.place}><Icon name="folder" size={13} /><Text style={[styles.metaText, { color: t.c.idle }]} numberOfLines={1}>{v.folder}</Text></View>
          {branch ? <View style={[styles.place, styles.shrink]}><Icon name="branch" size={13} /><Text style={[styles.metaText, styles.shrink, { color: t.c.idle }]} numberOfLines={1}>{branch}</Text></View> : null}
          {v.pinned ? <Icon name="pin" size={12} /> : null}
        </View>
      </View>
    </Pressable>
  );
}, (a, b) => sameRow(a, b) && a.branch === b.branch && a.context === b.context && a.selected === b.selected && a.machine === b.machine);

const SubRow = memo(function SubRow({ machine, row, selected }: { machine: Machine; row: Row; selected: boolean }) {
  const t = useTheme();
  const open = useOpen();
  const v = row.view;
  const n = row.marks.length;
  const lit = selected || v.state === "working" || v.state === "blocked";
  return (
    <Pressable onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} accessibilityLabel={`sub-agent ${v.title}`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.sub, { paddingLeft: subIconLeft(n) }, selected && { backgroundColor: t.c.selected }, pressed && { backgroundColor: t.c.hover }]}>
      <SubTreeLines marks={row.marks} />
      <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} size={18} selected={selected} />
      {t.name === "mono" && v.program && <ProgramLogo program={v.program as Program} size={13} color={t.c.idle} />}
      <Text numberOfLines={1} style={[styles.subName, { color: lit ? t.c.foreground : t.c.idle, fontFamily: t.font.ui }]}>{v.title}</Text>
      {(v.state === "blocked" || v.state === "done") && <StatusMark state={v.state} />}
    </Pressable>
  );
}, (a, b) => sameRow(a, b) && a.selected === b.selected && a.machine === b.machine);

const TerminalRow = memo(function TerminalRow({ machine, row }: { machine: Machine; row: Row }) {
  const t = useTheme();
  const open = useOpen();
  const v = row.view;
  return (
    <Pressable onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} delayLongPress={350} accessibilityLabel={`terminal ${v.title}`} style={styles.term}>
      <Icon name="terminal" size={18} />
      <Text style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 12.5 }}>{v.title}</Text>
      <Text style={{ color: t.c.idle, fontSize: 13 }}>{v.folder}</Text>
    </Pressable>
  );
}, sameRow);

const styles = StyleSheet.create({
  machine: { paddingTop: 4, paddingBottom: 10 },
  mrow: { height: 48, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 6, marginBottom: 2 },
  stem: { position: "absolute", left: 32, top: 24, bottom: -2, width: 1 },
  mname: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" },
  count: { flexDirection: "row", alignItems: "center", gap: 3 },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 14 },
  ib: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  note: { paddingLeft: 60, paddingBottom: 6, fontSize: 12.5 },
  hang: { paddingLeft: 46, paddingRight: 10, paddingBottom: 2 },
  card: { paddingVertical: 8, paddingLeft: 8, paddingRight: 10, borderRadius: 8, borderLeftWidth: 2, borderLeftColor: "transparent" },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { flex: 1, fontSize: 14.5 },
  meta: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 5 },
  barCol: { width: 24, alignItems: "center" },
  ctx: { width: 20, height: 3, borderRadius: 2, overflow: "hidden" },
  where: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, overflow: "hidden" },
  place: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0, maxWidth: "60%" },
  shrink: { flexShrink: 1, minWidth: 0 },
  metaText: { fontSize: 12, flexShrink: 1 },
  sub: { height: 34, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 10, borderRadius: 8 },
  subName: { flex: 1, fontSize: 14 },
  term: { height: 36, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 10 },
});
