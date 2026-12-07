import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { router } from "expo-router";
import { HarnsSsh } from "harns-ssh";
import { endpointFor } from "@/dev/endpoints";
import { useMachines } from "@/stores";
import { Icon } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";
import { background } from "@/services/background";

/** Settings → Machines: each machine's state, its order, Forget (here only), and Re-pin after a host key change. */
export function MachinesSettings() {
  const t = useTheme();
  const { machines, states, move, forget, repin } = useMachines();
  const repinNow = async (id: string, name: string) => {
    const ep = endpointFor(name);
    const hk = await HarnsSsh.probeHostKey(ep.host, ep.port);
    Alert.alert(`Re-pin ${name}?`, `New host key ${hk.sha256}. Only accept this if you changed the machine's SSH keys.`, [
      { text: "Cancel", style: "cancel" }, { text: "Re-pin", style: "destructive", onPress: () => repin(id, hk) }]);
  };
  return (
    <View style={styles.wrap} accessibilityLabel="Machines settings">
      {machines.map((m, i) => (
        <View key={m.id} style={[styles.row, { borderColor: t.c.lineSoft }]} accessibilityLabel={`machine ${m.name}`}>
          <Icon name="server" size={18} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.c.foreground, fontSize: 14.5 }}>{m.name}</Text>
            <Text style={{ color: t.c.idle, fontSize: 11.5 }}>{states[m.id]?.state ?? "offline"}{states[m.id]?.detail ? ` · ${states[m.id]?.detail}` : ""}</Text>
          </View>
          <Pressable accessibilityLabel={`Move ${m.name} up`} disabled={i === 0} onPress={() => move(m.id, -1)} style={styles.ib}><Icon name="chevron-down" size={16} color={i === 0 ? t.c.dim : t.c.idle} /></Pressable>
          <Pressable accessibilityLabel={`Re-pin ${m.name}`} onPress={() => background(repinNow(m.id, m.name))} style={styles.ib}><Icon name="shield" size={16} /></Pressable>
          <Pressable accessibilityLabel={`Forget ${m.name}`} onPress={() => forget(m.id)} style={styles.ib}><Icon name="x" size={16} color={t.c.blocked} /></Pressable>
        </View>
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel="Add machine" onPress={() => router.push("/connect")} style={[styles.add, { borderColor: t.c.border }]}>
        <Icon name="plus" size={16} color={t.c.foreground} /><Text style={{ color: t.c.foreground, fontSize: 14 }}>Add machine</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  ib: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  add: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "center", height: 44, borderRadius: 22, borderWidth: 1, marginTop: 12 },
});
