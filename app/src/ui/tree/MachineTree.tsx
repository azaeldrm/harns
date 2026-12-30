import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Dimensions, Pressable, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { Text } from "@/ui/Text";
import { machineRows, topStatus } from "@harns/core/model/agents.js";
import { attentionAgents, keepsFold, showFoldedAgents } from "@harns/core/model/folded-agents.js";
import { tree } from "@harns/core/model/terminals.js";
import type { Machine, MachineState } from "@/stores/machines";
import type { TerminalsState } from "@/services/machine-service";
import { sessionKey } from "@/services/session-key";
import { DragGroup, type DragHandle } from "../DragGroup";
import { Icon } from "../Icon";
import { ProgramLogo, type Program } from "../ProgramLogo";
import { useTheme } from "../theme";
import { MACHINE_LINE, SubTreeLines, TreeLine, markLine, subIconLeft } from "../TreeLines";
import { AgentIcon, StatusMark } from "./marks";
import { useAgentOrder, useMachines, useSettings, useUi } from "@/stores";
import { rangeColor } from "@harns/core/model/tones.js";
import { background } from "@/services/background";
import { openAgent } from "@/services/open-agent";
import { useTopInset } from "@/ui/insets";
import { useMotion } from "@/ui/motion/useMotion";
import { Busy, FLAT, Modal, stillTrack } from "@/ui/still";
import { isTablet } from "@/ui/useLandscape";
import {
  HOLD_MS,
  groupAgentBlocks,
  type AgentBlock,
  type TreeRow,
} from "./agent-drag";
import { useTreeScroll } from "./TreeScrollView";
import { useContextUse } from "./context";
import { MACHINE_MENU_SIZE, MACHINE_PLUS_ITEMS, anchorFromPress, canStartOnMachine, launchMachineTerminal, menuPosition, type AnchorRect } from "./machine-plus";

type Row = TreeRow;

const machineKey = (m: Machine) => m.id;
const blockKey = (b: AgentBlock) => b.key;

function openMachineDetails(id: string) {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  const { width, height } = Dimensions.get("window");
  if (isTablet(width, height)) { useUi.getState().setPanel({ kind: "machine", machine: id }); return; }
  router.push({ pathname: "/machine-card", params: { machine: id } });
}

/**
 * Reorderable list of machines in the tree: holding a machine's header and dragging moves the machine together with
 * its agents; holding and releasing without moving opens its details. Uses the same Animated/Still drag mechanics as
 * `AgentGroup`.
 */
export function MachineList({
  machines, states, byMachine, branches,
}: {
  machines: Machine[];
  states?: Record<string, { state: MachineState; detail?: string }>;
  byMachine?: Record<string, TerminalsState>;
  branches?: Record<string, Record<string, string>>;
}) {
  const motion = useMotion();
  const onHoldRelease = useCallback((m: Machine) => openMachineDetails(m.id), []);
  const onDrop = useCallback((list: readonly Machine[], from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    useMachines.getState().moveTo(list[from].id, to);
  }, []);
  const renderMachine = useCallback(
    (m: Machine, drag: DragHandle) => (
      <MachineSection machine={m} state={states?.[m.id]} terminals={byMachine?.[m.id]} branches={branches?.[m.id]} drag={drag} />
    ),
    [states, byMachine, branches],
  );
  return (
    <DragGroup
      items={machines}
      keyOf={machineKey}
      motion={motion}
      onHoldRelease={onHoldRelease}
      onDrop={onDrop}
      renderItem={renderMachine}
    />
  );
}

/** One machine and its agents, sub-agents and terminals, hung from the machine's icon as harns's Tree style draws them. */
export const MachineSection = memo(function MachineSection({
  machine, state, terminals, branches, drag,
}: {
  machine: Machine;
  state?: { state: MachineState; detail?: string };
  terminals?: TerminalsState;
  branches?: Record<string, string>;
  drag?: DragHandle;
}) {
  const t = useTheme();
  const motion = useMotion();
  const order = useAgentOrder((st) => st.order);
  const rows = useMemo(
    () => (terminals ? machineRows(tree(terminals), order, (term) => sessionKey(machine.id, term.address, term.created_ms)) : []),
    [terminals, order, machine.id],
  );
  const { pinned, unpinned, terminals: shellRows } = useMemo(
    () => groupAgentBlocks(rows, (r) => sessionKey(machine.id, r.view.address, r.view.createdMs)),
    [rows, machine.id],
  );
  const context = useContextUse(machine.id);
  const selected = useUi((st) => (st.middle ? undefined : st.selected));
  const rawSelected = useUi((st) => st.selected);
  const shows = useUi((st) => st.shows);
  const showFolded = useSettings((st) => showFoldedAgents(st.foldedAgents));
  const s = state?.state ?? "connecting";
  const note = s === "offline" || s === "incompatible" ? (s === "incompatible" ? "hc version not supported" : "Offline") : s === "connecting" && !terminals ? "Connecting…" : rows.length ? null : "No agents";
  const folded = useUi((st) => Boolean(st.folded[machine.id]));
  const topAgentRows = useMemo(() => rows.filter((r) => r.kind === "agent"), [rows]);
  const topAgentViews = useMemo(() => topAgentRows.map((r) => r.view), [topAgentRows]);
  const foldedRows = useMemo(() => {
    if (!folded || !showFolded) return [];
    const keep = new Set(attentionAgents(topAgentViews).map((a) => a.address));
    return topAgentRows.filter((r) => keep.has(r.view.address));
  }, [folded, showFolded, topAgentViews, topAgentRows]);
  const hangs = folded ? foldedRows.length > 0 : rows.length > 0;
  const agents = rows.filter((r: Row) => r.kind !== "terminal").length;
  /** The folded header's mark: the most urgent main agent, as the desktop's band (sub-agents stay out of it, as they do of the folded list). */
  const top = folded ? topStatus(topAgentRows) : null;
  const prevSel = useRef({ selected: rawSelected, shows });
  useEffect(() => {
    if (prevSel.current.selected === rawSelected && prevSel.current.shows === shows) return;
    const prefix = `${machine.id}/`;
    if (folded && rawSelected?.startsWith(prefix)) {
      const addr = rawSelected.slice(prefix.length);
      const match = rows.find((r) => r.view.address === addr);
      if (!match) return;
      prevSel.current = { selected: rawSelected, shows };
      if (!keepsFold(topAgentViews, addr, match.kind === "sub", showFolded)) {
        useUi.getState().unfold(machine.id);
      }
      return;
    }
    prevSel.current = { selected: rawSelected, shows };
  }, [rawSelected, shows, folded, machine.id, rows, topAgentViews, showFolded]);
  const a11yActions = useMemo(() => {
    const list: { name: string; label: string }[] = [];
    if (drag?.canMoveUp) list.push({ name: "moveUp", label: "Move up" });
    if (drag?.canMoveDown) list.push({ name: "moveDown", label: "Move down" });
    return list.length ? list : undefined;
  }, [drag?.canMoveUp, drag?.canMoveDown]);
  const header = (
    <Pressable
      onPress={() => useUi.getState().toggleFold(machine.id)}
      onLongPress={drag ? undefined : () => openMachineDetails(machine.id)}
      delayLongPress={drag ? undefined : HOLD_MS}
      style={styles.mname}
      accessibilityRole="button"
      accessibilityLabel={machine.name}
      accessibilityState={{ expanded: !folded }}
      accessibilityHint="Tap to fold its agents, hold for its details, or hold and drag to reorder"
      accessibilityActions={a11yActions}
      onAccessibilityAction={a11yActions ? (e) => {
        if (e.nativeEvent.actionName === "moveUp") drag?.onMove(-1);
        else if (e.nativeEvent.actionName === "moveDown") drag?.onMove(1);
      } : undefined}
    >
      <View style={[styles.disc, { backgroundColor: t.c.hover }, t.eink && { backgroundColor: t.c.background, borderColor: t.c.border, borderWidth: 1 }]}><Icon name="server" size={16} /></View>
      {/* E Ink says an unreachable machine in gray and in the note under it, not by fading its rows */}
      <Text numberOfLines={1} style={[styles.name, { color: t.eink && (s === "offline" || s === "incompatible") ? t.c.dim : t.c.foreground, fontWeight: "600" }]}>{machine.name}</Text>
      <Icon name={folded ? "chevron-right" : "chevron-down"} size={14} color={t.c.dim} />
      {folded && rows.length > 0 && (
        <View style={styles.count} accessibilityLabel={`${agents} agent${agents === 1 ? "" : "s"}`}>
          <Icon name="bot" size={13} color={t.c.dim} />
          <Text style={{ color: t.c.dim, fontSize: 12, fontWeight: "500" }}>{agents}</Text>
        </View>
      )}
      {top && <StatusMark state={top} />}
      {s === "connecting" && <Busy size="small" color={t.c.idle} />}
    </Pressable>
  );
  return (
    <View style={[styles.machine, !t.eink && (s === "offline" || s === "incompatible") && { opacity: 0.55 }]} accessibilityLabel={`machine ${machine.name}`}>
      <View style={styles.mrow}>
        {hangs && <View style={[styles.stem, { backgroundColor: t.c.tree }]} />}
        {/* tap folds the machine's agents (as the desktop), hold opens its details, hold and drag reorders it */}
        {drag ? (
          <GestureDetector gesture={drag.gesture}>
            <View collapsable={false} style={styles.mnameWrap}>{header}</View>
          </GestureDetector>
        ) : header}
        <MachinePlusButton machine={machine} state={s} terminals={terminals} />
      </View>
      {note && <Text style={[styles.note, { color: t.c.dim }]}>{note}</Text>}
      {!folded && pinned.length > 0 && (
        <AgentGroup machine={machine} blocks={pinned} branches={branches} context={context} selected={selected} motion={motion} />
      )}
      {!folded && unpinned.length > 0 && (
        <AgentGroup machine={machine} blocks={unpinned} branches={branches} context={context} selected={selected} motion={motion} />
      )}
      {!folded && shellRows.map((r: Row) => (
        <Hang key={r.view.address} line={markLine(r.trunk)} elbowAt={18}>
          <TerminalRow machine={machine} row={r} />
        </Hang>
      ))}
      {folded && foldedRows.map((r: Row, i: number) => (
        <Hang key={r.view.address} line={markLine(i === foldedRows.length - 1 ? "└" : "├")} elbowAt={20}>
          <AgentCard
            machine={machine}
            row={r}
            branch={branches?.[r.view.cwd]}
            context={context?.[r.view.address]}
            selected={selected === `${machine.id}/${r.view.address}`}
            allowLongPress
          />
        </Hang>
      ))}
    </View>
  );
});

type AgentGroupProps = {
  machine: Machine;
  blocks: AgentBlock[];
  branches?: Record<string, string>;
  context?: Record<string, number> | null;
  selected?: string | null;
  motion: boolean;
};

function commitMove(blocks: readonly AgentBlock[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= blocks.length || to >= blocks.length) return;
  useAgentOrder.getState().move(blocks[from].key, blocks[to].key, to > from, blocks.map((b) => b.key));
}

/**
 * One reorderable group of top-level agent blocks (either pinned or unpinned within a machine): animated drag with
 * Reanimated when motion is on, or a still variant with zero animations under E Ink and Android's "Remove animations".
 */
function AgentGroup({ machine, blocks, branches, context, selected, motion }: AgentGroupProps) {
  const onHoldRelease = useCallback((b: AgentBlock) => actions(machine, b.row.view.address), [machine]);
  const onDrop = useCallback((list: readonly AgentBlock[], from: number, to: number) => commitMove(list, from, to), []);
  const renderBlock = useCallback(
    (block: AgentBlock, drag: DragHandle) => (
      <>
        <Hang line={markLine(block.row.trunk)} elbowAt={20}>
          <GestureDetector gesture={drag.gesture}>
            <View collapsable={false}>
              <AgentCard
                machine={machine}
                row={block.row}
                branch={branches?.[block.row.view.cwd]}
                context={context?.[block.row.view.address]}
                selected={selected === `${machine.id}/${block.row.view.address}`}
                canMoveUp={drag.canMoveUp}
                canMoveDown={drag.canMoveDown}
                onMove={drag.onMove}
              />
            </View>
          </GestureDetector>
        </Hang>
        {block.subs.map((sub) => (
          <Hang key={sub.view.address} line={markLine(sub.trunk)} elbowAt={20} tight>
            <SubRow machine={machine} row={sub} selected={selected === `${machine.id}/${sub.view.address}`} />
          </Hang>
        ))}
      </>
    ),
    [machine, branches, context, selected],
  );
  return (
    <DragGroup
      items={blocks}
      keyOf={blockKey}
      motion={motion}
      onHoldRelease={onHoldRelease}
      onDrop={onDrop}
      renderItem={renderBlock}
    />
  );
}

/**
 * A machine row's + button and its anchored popover (Terminal / Chat). Disabled when the machine has no connection,
 * and shows a busy indicator while a terminal is starting so it can't be started twice.
 */
function MachinePlusButton({ machine, state, terminals }: { machine: Machine; state: MachineState; terminals?: TerminalsState }) {
  const t = useTheme();
  const open = useOpen();
  const topInset = useTopInset();
  const viewport = useWindowDimensions();
  const connected = canStartOnMachine(state);
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const [menuSize, setMenuSize] = useState(MACHINE_MENU_SIZE);
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);
  const alive = useRef(true);
  const btnRef = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => () => { alive.current = false; }, []);

  const openMenu = (e: GestureResponderEvent) => {
    if (!connected || starting.current) return;
    const approx = anchorFromPress(e);
    if (approx) setAnchor(approx);
    setMenuOpen(true);
    btnRef.current?.measureInWindow?.((x, y, width, height) => {
      if (alive.current && (width > 0 || height > 0)) setAnchor({ x, y, width, height });
    });
  };

  const startNewTerminal = async () => {
    if (starting.current || !connected) return;
    starting.current = true;
    setBusy(true);
    try {
      const address = await launchMachineTerminal(machine.id, state, terminals?.terminals);
      if (!alive.current) return;
      if (address) {
        setMenuOpen(false);
        open(machine, address);
      }
    } catch {
      // let the user retry if starting the shell fails
    } finally {
      starting.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const startNewChat = () => {
    if (starting.current) return;
    setMenuOpen(false);
    router.push({ pathname: "/new", params: { machine: machine.id } });
  };

  const pos = menuPosition(anchor, viewport, menuSize, topInset + 56);
  const buttonDisabled = !connected || busy;

  return (
    <>
      <View ref={btnRef} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`New on ${machine.name}`}
          accessibilityHint="Start a terminal or chat"
          accessibilityState={{ expanded: menuOpen, disabled: buttonDisabled, busy }}
          disabled={buttonDisabled}
          onPress={openMenu}
          style={styles.ib}
        >
          {busy ? <Busy size="small" color={t.c.idle} /> : <Icon name="plus" size={20} color={connected ? undefined : t.c.dim} />}
        </Pressable>
      </View>
      {menuOpen && (
        <Modal transparent animationType="fade" onRequestClose={() => setMenuOpen(false)} statusBarTranslucent>
          <Pressable style={styles.scrim} onPress={() => setMenuOpen(false)} accessibilityLabel="Close" />
          <View
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              if (width > 0 && height > 0) setMenuSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
            }}
            style={[styles.menu, { top: pos.top, left: pos.left, backgroundColor: t.c.raised, borderColor: t.c.border }, t.eink && FLAT]}
            accessibilityLabel={`Start on ${machine.name}`}
          >
            {MACHINE_PLUS_ITEMS.map((item) => {
              const isTerm = item.id === "terminal";
              const itemBusy = isTerm && busy;
              const itemDisabled = busy || (isTerm && !connected);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ disabled: itemDisabled, busy: itemBusy }}
                  disabled={itemDisabled}
                  onPress={isTerm ? () => background(startNewTerminal()) : startNewChat}
                  style={({ pressed }) => [styles.menuItem, itemDisabled && !t.eink && { opacity: 0.5 }, pressed && !itemDisabled && !t.eink && { backgroundColor: t.c.selected }]}
                >
                  <View style={styles.menuIcon}>
                    {itemBusy ? <Busy size="small" color={t.c.idle} /> : <Icon name={item.icon} size={18} color={itemDisabled ? t.c.dim : t.c.foreground} />}
                  </View>
                  <Text style={{ color: itemDisabled ? t.c.dim : t.c.foreground, fontSize: 15 }}>{itemBusy ? "Starting…" : item.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Modal>
      )}
    </>
  );
}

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

export function pushAgent(machine: Machine, address: string) {
  useUi.getState().select(`${machine.id}/${address}`); // back on the tree, the last chat opened stays selected
  openAgent(machine.id, address);
}
/** How a tap on an agent opens it: pushed from the home screen; the drawer in a conversation swaps to it instead,
 * and a tablet's list shows it in the chat pane. */
export const TreeOpen = createContext<(machine: Machine, address: string) => void>(pushAgent);
const useOpen = () => useContext(TreeOpen);
function actions(machine: Machine, address: string) {
  const { width, height } = Dimensions.get("window");
  if (isTablet(width, height)) { useUi.getState().setPanel({ kind: "agent", machine: machine.id, address }); return; }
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
    <View style={[styles.ctx, { backgroundColor: t.c.tree }, stillTrack(t)]} accessibilityLabel={label}>
      {percent != null && <View style={{ width: `${Math.max(6, health ? 100 - percent : percent)}%`, height: "100%", borderRadius: 2,
        backgroundColor: health ? rangeColor(t.c, percent / 100) : t.c.foreground }} />}
    </View>
  );
}

/** For a row's own view: brings it into sight as it becomes the selected one. */
function useRevealed(selected: boolean) {
  const row = useRef<ComponentRef<typeof View>>(null);
  const reveal = useTreeScroll()?.reveal;
  useEffect(() => { if (selected) reveal?.(row.current); }, [selected, reveal]);
  return row;
}

const AgentCard = memo(function AgentCard({
  machine, row, branch, context, selected, canMoveUp, canMoveDown, onMove, allowLongPress,
}: {
  machine: Machine;
  row: Row;
  branch?: string;
  context?: number;
  selected: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMove?: (dir: -1 | 1) => void;
  allowLongPress?: boolean;
}) {
  const t = useTheme();
  const open = useOpen();
  const v = row.view;
  const shown = useRevealed(selected);
  const lit = selected || v.state === "working" || v.state === "blocked";
  const a11yActions = useMemo(() => {
    const list: { name: string; label: string }[] = [];
    if (canMoveUp) list.push({ name: "moveUp", label: "Move up" });
    if (canMoveDown) list.push({ name: "moveDown", label: "Move down" });
    return list.length ? list : undefined;
  }, [canMoveUp, canMoveDown]);
  return (
    <Pressable
      ref={shown}
      onPress={() => open(machine, v.address)}
      onLongPress={allowLongPress ? () => actions(machine, v.address) : undefined}
      delayLongPress={allowLongPress ? HOLD_MS : undefined}
      accessibilityLabel={`agent ${v.title}`}
      accessibilityState={{ selected }}
      accessibilityActions={a11yActions}
      onAccessibilityAction={a11yActions ? (e) => {
        if (e.nativeEvent.actionName === "moveUp") onMove?.(-1);
        else if (e.nativeEvent.actionName === "moveDown") onMove?.(1);
      } : undefined}
      style={({ pressed }) => [styles.card, selected && { backgroundColor: t.c.selected, borderLeftColor: t.c.foreground }, pressed && !t.eink && { backgroundColor: t.c.hover }]}
    >
      <View style={styles.cardTop}>
        <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} selected={selected} />
        <Text numberOfLines={1} style={[styles.title, { color: lit ? t.c.foreground : t.c.idle, fontFamily: t.font.ui }]}>{v.title}</Text>
        {(v.state === "blocked" || v.state === "done" || (t.eink && v.state === "working")) && <StatusMark state={v.state} />}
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
}, (a, b) => sameRow(a, b) && a.branch === b.branch && a.context === b.context && a.selected === b.selected
  && a.machine === b.machine && a.canMoveUp === b.canMoveUp && a.canMoveDown === b.canMoveDown && a.onMove === b.onMove
  && a.allowLongPress === b.allowLongPress);

const SubRow = memo(function SubRow({ machine, row, selected }: { machine: Machine; row: Row; selected: boolean }) {
  const t = useTheme();
  const open = useOpen();
  const v = row.view;
  const shown = useRevealed(selected);
  const n = row.marks.length;
  const lit = selected || v.state === "working" || v.state === "blocked";
  return (
    <Pressable ref={shown} onPress={() => open(machine, v.address)} onLongPress={() => actions(machine, v.address)} accessibilityLabel={`sub-agent ${v.title}`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.sub, { paddingLeft: subIconLeft(n) }, selected && { backgroundColor: t.c.selected }, pressed && !t.eink && { backgroundColor: t.c.hover }]}>
      <SubTreeLines marks={row.marks} />
      <AgentIcon program={v.program as Program} state={v.state} keyFor={`${machine.id}/${v.address}`} size={18} selected={selected} />
      {t.name === "mono" && v.program && <ProgramLogo program={v.program as Program} size={13} color={t.c.idle} />}
      <Text numberOfLines={1} style={[styles.subName, { color: lit ? t.c.foreground : t.c.idle, fontFamily: t.font.ui }]}>{v.title}</Text>
      {(v.state === "blocked" || v.state === "done" || (t.eink && v.state === "working")) && <StatusMark state={v.state} />}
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
  mnameWrap: { flex: 1, alignSelf: "stretch" },
  mname: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" },
  count: { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  /** a long name gives way, so the folded count and mark stay clear of the + button */
  name: { fontSize: 14, flexShrink: 1 },
  ib: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  scrim: { flex: 1 },
  menu: { position: "absolute", minWidth: MACHINE_MENU_SIZE.width, borderRadius: 14, borderWidth: 1, paddingVertical: 6, elevation: 8 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46, paddingHorizontal: 16, paddingVertical: 8 },
  menuIcon: { width: 20, alignItems: "center", justifyContent: "center" },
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
