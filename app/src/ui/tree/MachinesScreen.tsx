import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useMachines, useTerminals } from "@/stores";
import { Icon } from "../Icon";
import { Logo } from "../motion/Logo";
import { Orb } from "../motion/Orb";
import { useTheme } from "../theme";
import { MachineSection } from "./MachineTree";
import { useBranches } from "./branches";

/** The Machines tab: every linked machine's agents, as harns's sidebar shows them, and New agent in the top bar. */
export function MachinesScreen() {
  const t = useTheme();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const branches = useBranches();
  const working = Object.values(byMachine).some((m) => Object.values(m.terminals).some((x: any) => x?.status?.state === "working"));
  return (
    <View style={[styles.screen, { backgroundColor: t.c.background }]} accessibilityLabel="Machines">
      <View style={styles.bar}>
        {t.name === "mono" ? <Orb state="listening" size={26} /> : <Logo size={26} working={working} />}
        <Text style={[styles.brand, { color: t.c.foreground, fontFamily: t.font.uiSemibold }]}>harns</Text>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityLabel="Search" style={styles.ib}><Icon name="search" size={18} /></Pressable>
        <Pressable accessibilityLabel="New agent" onPress={() => router.push("/new")} style={styles.ib}><Icon name="plus" size={22} color={t.c.foreground} /></Pressable>
      </View>
      {machines.length === 0 ? (
        <View style={styles.empty}>
          <Text style={{ color: t.c.idle, fontSize: 14, textAlign: "center" }}>No machines yet. Connect one to see its agents here.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Connect a machine" onPress={() => router.push("/connect")} style={[styles.btn, { backgroundColor: t.c.accent }]}>
            <Text style={{ color: t.c.onAccent, fontFamily: t.font.uiSemibold, fontSize: 15 }}>Connect a machine</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 20 }} accessibilityLabel="Machine list">
          {machines.map((m) => <MachineSection key={m.id} machine={m} state={states[m.id]} terminals={byMachine[m.id]} branches={branches[m.id]} />)}
        </ScrollView>
      )}
      <UsageStrip />
    </View>
  );
}

/** Today's tokens and the last 14 days, under the tree (filled by the usage service). */
function UsageStrip() {
  const t = useTheme();
  return (
    <View style={[styles.strip, { borderTopColor: t.c.lineSoft }]} accessibilityLabel="Usage strip">
      <Icon name="coins" size={14} />
      <Text style={{ color: t.c.idle, fontSize: 12 }}>Usage</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: 34 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 18, paddingRight: 8 },
  brand: { fontSize: 19, letterSpacing: -0.2 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  btn: { height: 48, paddingHorizontal: 22, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  strip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderTopWidth: 1 },
});
