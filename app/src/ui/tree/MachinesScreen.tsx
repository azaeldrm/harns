import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { useMachines, useSettings, useTerminals } from "@/stores";
import { Icon } from "../Icon";
import { Logo } from "../motion/Logo";
import { Orb } from "../motion/Orb";
import { useTheme } from "../theme";
import { UsageStrip } from "../usage/UsageViews";
import { MachineSection } from "./MachineTree";
import { useBranches } from "./branches";
import { useContextReader } from "./context";
import { useTopInset } from "@/ui/insets";

/** The Machines tab: every linked machine's agents, as harns's sidebar shows them, and New agent in the top bar. */
export function MachinesScreen() {
  const t = useTheme();
  const top = useTopInset();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const usagePlace = useSettings((s) => s.usagePlace);
  const branches = useBranches();
  useContextReader();
  const working = Object.values(byMachine).some((m) => Object.values(m.terminals).some((x: any) => x?.status?.state === "working"));
  return (
    <View style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} accessibilityLabel="Machines">
      <View style={styles.bar}>
        {t.name === "mono" ? <Orb state="listening" size={26} /> : <Logo size={26} working={working} />}
        <Text style={[styles.brand, { color: t.c.foreground, fontWeight: "600" }]}>harns</Text>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityLabel="Search" style={styles.ib}><Icon name="search" size={18} /></Pressable>
        <Pressable accessibilityLabel="New agent" onPress={() => router.push("/new")} style={styles.ib}><Icon name="plus" size={22} color={t.c.foreground} /></Pressable>
      </View>
      {machines.length === 0 ? (
        <View style={styles.empty}>
          <Text style={{ color: t.c.idle, fontSize: 14, textAlign: "center" }}>No machines yet. Connect one to see its agents here.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Connect a machine" onPress={() => router.push("/connect")} style={[styles.btn, { backgroundColor: t.c.accent }]}>
            <Text style={{ color: t.c.onAccent, fontWeight: "600", fontSize: 15 }}>Connect a machine</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 20 }} accessibilityLabel="Machine list">
          {machines.map((m) => <MachineSection key={m.id} machine={m} state={states[m.id]} terminals={byMachine[m.id]} branches={branches[m.id]} />)}
        </ScrollView>
      )}
      {usagePlace === "strip" && <UsageStrip />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 18, paddingRight: 8 },
  brand: { fontSize: 19, letterSpacing: -0.2 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  btn: { height: 48, paddingHorizontal: 22, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
