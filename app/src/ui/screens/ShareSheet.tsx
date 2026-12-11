import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Modal, ScrollView } from "@/ui/still";
import { cancelShare, deliverShare, shareSummary, shareTargets } from "@/services/share";
import { useMachines, useTerminals, useUi } from "@/stores";
import { useShare } from "@/stores/share";
import { Icon } from "@/ui/Icon";
import { ProgramLogo, type Program } from "@/ui/ProgramLogo";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { background } from "@/services/background";

/**
 * Something shared from another app: which agent is it for? Lists every running agent (the last one opened first);
 * picking one opens it with the files on their way and any text in the message.
 */
export function ShareSheet() {
  const t = useTheme();
  const pending = useShare((s) => s.pending);
  const machines = useMachines((s) => s.machines);
  const byMachine = useTerminals((s) => s.byMachine);
  const selected = useUi((s) => s.selected);
  const targets = useMemo(() => shareTargets(machines, byMachine, selected), [machines, byMachine, selected]);
  if (!pending) return null;
  const pick = (machine: string, address: string) => {
    useShare.getState().set(null);
    background(deliverShare(pending, { machine, address }));
  };
  const waiting = machines.length > 0 && machines.some((m) => !byMachine[m.id]);
  return (
    <Modal transparent animationType="slide" onRequestClose={cancelShare} statusBarTranslucent>
      <Pressable style={[styles.scrim, t.eink && styles.clear]} onPress={cancelShare} accessibilityLabel="Cancel sharing" />
      <View style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }, t.eink && { borderTopWidth: 2 }]} accessibilityLabel="Share to an agent">
        <Text style={[styles.h, { color: t.c.foreground }]}>Send to an agent</Text>
        <Text numberOfLines={1} style={[styles.sub, { color: t.c.idle }]}>{shareSummary(pending)}</Text>
        <ScrollView style={{ maxHeight: 420 }}>
          {targets.map((a, i) => (
            <Pressable key={`${a.machine}/${a.address}`} onPress={() => pick(a.machine, a.address)} accessibilityRole="button" accessibilityLabel={`Send to ${a.title}`}
              style={({ pressed }) => [styles.row, { borderBottomColor: t.c.lineSoft }, pressed && !t.eink && { backgroundColor: t.c.selected }]}>
              <ProgramLogo program={a.program as Program} size={18} color={t.c.idle} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: t.c.foreground, fontSize: 14.5 }}>{a.title}</Text>
                <Text numberOfLines={1} style={{ color: t.c.idle, fontSize: 12 }}>
                  {a.folder} · {a.machineName}{i === 0 && selected === `${a.machine}/${a.address}` ? " · last opened" : a.state === "blocked" ? " · needs you" : ""}
                </Text>
              </View>
              <Icon name="chevron-right" size={18} />
            </Pressable>
          ))}
          {targets.length === 0 && (
            <Text style={[styles.empty, { color: t.c.idle }]}>
              {machines.length === 0 ? "Connect a machine first, then share again." : waiting ? "Connecting to your machines…" : "No agents are running. Start one, then share again."}
            </Text>
          )}
        </ScrollView>
        <Pressable onPress={cancelShare} accessibilityRole="button" accessibilityLabel="Cancel" style={styles.cancel}>
          <Text style={{ color: t.c.idle, fontSize: 14.5, textDecorationLine: t.eink ? "underline" : "none" }}>Cancel</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "#0008" },
  clear: { backgroundColor: "transparent" },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderBottomWidth: 0, paddingTop: 18, paddingBottom: 28 },
  h: { fontSize: 17, fontWeight: "600", marginHorizontal: 20 },
  sub: { fontSize: 12.5, marginHorizontal: 20, marginTop: 2, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { fontSize: 13.5, marginHorizontal: 20, marginVertical: 18 },
  cancel: { alignSelf: "center", paddingHorizontal: 24, paddingVertical: 12, marginTop: 6 },
});
