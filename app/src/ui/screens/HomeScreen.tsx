import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { useAgentWalk } from "@/services/agent-walk";
import { useKeys, useTaking } from "@/services/keys";
import { openAgent } from "@/services/open-agent";
import { placeOf } from "@/services/session-key";
import { useUi } from "@/stores";
import type { Machine } from "@/stores/machines";
import { AgentActionsSheet } from "@/ui/screens/AgentActionsSheet";
import { AgentScreen } from "@/ui/screens/AgentScreen";
import { KeyBarSheet } from "@/ui/screens/KeyBarSheet";
import { MachineCardSheet } from "@/ui/screens/MachineCardSheet";
import { PastScreen } from "@/ui/screens/PastScreen";
import { SettingsRail, SettingsSectionScreen } from "@/ui/screens/SettingsScreen";
import { StatsScreen } from "@/ui/stats/StatsScreen";
import { Text } from "@/ui/Text";
import { ChatPane, usePanes } from "@/ui/panes";
import { PaneSheet } from "@/ui/PaneSheet";
import { useBottomInset } from "@/ui/insets";
import { useTheme } from "@/ui/theme";
import { MachinesScreen } from "@/ui/tree/MachinesScreen";
import { TreeOpen, pushAgent } from "@/ui/tree/MachineTree";
import { SidebarFoot } from "@/ui/tree/SidebarFoot";

const pick = (m: Machine, address: string) => {
  useUi.getState().setPanel(null);
  useUi.getState().select(`${m.id}/${address}`);
};

/** Android's Back: an open middle-pane detail panel closes first, then the side panes return, then what covers a pane closes. */
function back(): boolean {
  const ui = useUi.getState();
  if (ui.panel) { ui.setPanel(null); return true; }
  if (!ui.alone) return uncover();
  ui.setAlone(false);
  return true;
}

/** Closes what covers a pane, the last opened first; false when nothing does. */
function uncover(): boolean {
  const ui = useUi.getState();
  if (ui.panel) ui.setPanel(null);
  else if (ui.past && !ui.alone) ui.setPast(false);
  else if (ui.middle) ui.setMiddle(null);
  else return false;
  return true;
}

/**
 * The Machines tab. On a phone, the machines; on a tablet, the desktop layout's panes: the machines, the selected
 * agent's chat or terminal, and on its side Stats. The panes keep their places as it turns, so nothing starts over.
 * Settings, and Stats while it has no pane, open in the middle over the chat; the Settings rail and Past sessions
 * cover the machines; long-pressing a machine or agent opens its details as a bottom panel confined to the middle pane.
 * Ctrl+B leaves the middle alone.
 */
export function HomeScreen() {
  const t = useTheme();
  const full = usePanes();
  const alone = useUi((s) => s.alone) && full !== null;
  const panes = useMemo(() => (full && alone ? { list: 0, chat: full.list + full.chat + full.stats, stats: 0 } : full), [full, alone]);
  const selected = useUi((s) => s.selected);
  const shows = useUi((s) => s.shows);
  const past = useUi((s) => s.past);
  const panel = useUi((s) => s.panel);
  const closePanel = useCallback(() => useUi.getState().setPanel(null), []);
  const statsPane = Boolean(full?.stats);
  const middle = useUi((s) => (s.middle === "stats" && statsPane ? null : s.middle));
  const settingsSection = useUi((s) => s.settingsSection);
  // turned to where Stats has its pane: the middle is the chat's again
  useEffect(() => { if (statsPane && useUi.getState().middle === "stats") useUi.getState().setMiddle(null); }, [statsPane]);
  const bottom = useBottomInset();
  const pane = useMemo(() => (panes ? { width: panes.chat, right: panes.stats } : null), [panes]);
  const front = useRef(false);
  useFocusEffect(useCallback(() => { front.current = true; return () => { front.current = false; }; }, []));
  const tablet = Boolean(panes), was = useRef(tablet);
  useFocusEffect(useCallback(() => {
    if (!tablet) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", back);
    return () => sub.remove();
  }, [tablet]));
  useTaking("panes", tablet);
  useKeys((key) => {
    if (key === "panes") {
      if (useUi.getState().middle === "settings") return false;
      useUi.getState().setAlone(!alone);
      return true;
    }
    return tablet && (key === "escape" || key === "swipe") && uncover();
  }, true);
  useAgentWalk((m, address) => { if (tablet) useUi.getState().select(`${m}/${address}`); else openAgent(m, address); });
  // narrowed to a phone's window (split screen, a folded phone): what was open goes on, in its own screen or tab
  useEffect(() => {
    if (was.current && !tablet) {
      const ui = useUi.getState();
      const openPanel = ui.panel;
      const page = ui.past ? "/past" : ui.middle === "settings" ? `/settings/${ui.settingsSection}` : ui.middle === "stats" ? "/stats" : null;
      ui.setPanel(null);
      ui.setPast(false);
      ui.setMiddle(null);
      if (front.current && openPanel) {
        if (openPanel.kind === "machine") router.push({ pathname: "/machine-card", params: { machine: openPanel.machine } });
        else if (openPanel.kind === "agent") router.push({ pathname: "/agent-actions", params: { machine: openPanel.machine, address: openPanel.address } });
        else router.push("/terminal-keys");
      } else if (front.current && page) router.navigate(page);
      else if (front.current && selected) openAgent(...placeOf(selected));
    }
    was.current = tablet;
  }, [tablet, selected]);
  const line = { borderColor: t.eink ? t.c.border : t.c.lineSoft };
  const [machine, address] = selected ? placeOf(selected) : [];
  return (
    <View style={[styles.row, panes && { paddingBottom: bottom, backgroundColor: t.c.background }]}>
      <View testID="list-pane" style={panes ? [styles.list, line, { width: panes.list }, alone && styles.away] : styles.fill} importantForAccessibility={alone ? "no-hide-descendants" : "auto"}>
        {/* stays under Past sessions and Settings, where it was scrolled to */}
        <View testID="machines" style={[styles.fill, alone && { width: full.list }]} pointerEvents={panes && (past || middle === "settings") ? "none" : "auto"} importantForAccessibility={panes && (past || middle === "settings") ? "no-hide-descendants" : "auto"}>
          <TreeOpen.Provider value={panes ? pick : pushAgent}><MachinesScreen /></TreeOpen.Provider>
          {panes && <SidebarFoot stats={!statsPane} />}
        </View>
        {panes && middle === "settings" && (
          <View testID="settings-pane" style={StyleSheet.absoluteFill} pointerEvents={past ? "none" : "auto"} importantForAccessibility={past ? "no-hide-descendants" : "auto"}>
            <SettingsRail
              section={settingsSection}
              onSelect={(id) => useUi.getState().setSettingsSection(id)}
              onClose={() => useUi.getState().setMiddle(null)}
            />
          </View>
        )}
        {panes && past && <View testID="past-pane" style={StyleSheet.absoluteFill}><PastScreen onClose={() => useUi.getState().setPast(false)} /></View>}
      </View>
      {panes && (
        <View testID="chat-pane" style={styles.fill}>
          {middle === "settings" ? <ChatPane.Provider value={pane}><SettingsSectionScreen section={settingsSection} mode="tablet" /></ChatPane.Provider> : middle === "stats" ? <StatsScreen /> : machine && address ? (
            <ChatPane.Provider value={pane}><AgentScreen key={`${selected}#${shows}`} at={{ machine, address }} /></ChatPane.Provider>
          ) : (
            <View style={[styles.empty, { backgroundColor: t.c.canvas }]}><Text style={{ color: t.c.idle, fontSize: 14 }}>Pick an agent</Text></View>
          )}
          {panel && (
            <PaneSheet
              contentKey={panel.kind === "machine" ? `machine:${panel.machine}` : panel.kind === "agent" ? `agent:${panel.machine}/${panel.address}` : "terminal-keys"}
              label={panel.kind === "machine" ? "machine card" : panel.kind === "agent" ? "agent actions" : "key bar"}
              onClose={closePanel}
            >
              {panel.kind === "machine"
                ? <MachineCardSheet key={`machine:${panel.machine}`} machine={panel.machine} />
                : panel.kind === "agent"
                  ? <AgentActionsSheet key={`agent:${panel.machine}/${panel.address}`} machine={panel.machine} address={panel.address} onClose={closePanel} />
                  : <KeyBarSheet key="terminal-keys" />}
            </PaneSheet>
          )}
        </View>
      )}
      {panes && panes.stats > 0 && <View testID="stats-pane" style={[styles.stats, line, { width: panes.stats }]}><StatsScreen /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: "row" },
  fill: { flex: 1 },
  list: { borderRightWidth: 1 },
  away: { borderRightWidth: 0, overflow: "hidden" }, // as wide inside as ever, so its rows and its place stay
  stats: { borderLeftWidth: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
});
