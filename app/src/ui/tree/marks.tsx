import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { workState } from "@harns/core/model/orb-states.js";
import { Icon } from "../Icon";
import { Orb } from "../motion/Orb";
import type { OrbState } from "../motion/orb-model";
import { Spinner } from "../motion/Spinner";
import { ProgramLogo, type Program } from "../ProgramLogo";
import { useTheme } from "../theme";

/** The agent's icon: its bot with the program's logo at the corner; in Monochrome an orb (as on the desktop). */
export function AgentIcon({ program, state, keyFor, size = 24, selected }: { program: Program | null; state: string; keyFor: string; size?: number; selected?: boolean }) {
  const t = useTheme();
  if (t.name === "mono" && program) {
    const orb: OrbState = state === "working" ? (workState(keyFor) as OrbState) : state === "blocked" ? "listening" : "breathing";
    return <Orb state={orb} size={size} />;
  }
  const color = selected || state === "working" || state === "blocked" ? t.c.foreground : t.c.idle;
  return (
    <View style={{ width: size, height: size }}>
      <Icon name={program ? "bot-small" : "terminal"} size={size} color={color} />
      {program && (
        <View style={[styles.badge, { backgroundColor: selected ? t.c.selected : t.c.background, right: -5, bottom: -3 }]}>
          <ProgramLogo program={program} size={Math.round(size * 0.54)} color={color} />
        </View>
      )}
    </View>
  );
}

/** Right-hand status: a spinner while working (not in Monochrome, where the orb says it), "Needs you", or the check of a
 * finished agent not yet seen. E Ink says it in words too: "Working" by a still mark, "Needs you" white on black. */
export function StatusMark({ state }: { state: string }) {
  const t = useTheme();
  if (state === "working") {
    if (t.eink) return <View style={styles.needs}><Spinner size={13} /><Text style={{ color: t.c.foreground, fontSize: 12, fontWeight: "600" }}>Working</Text></View>;
    return t.name === "mono" ? null : <Spinner />;
  }
  if (state === "blocked" && t.eink) {
    return (
      <View style={[styles.pill, { backgroundColor: t.c.foreground }]} accessibilityLabel="Needs you">
        <Text style={{ color: t.c.background, fontSize: 12, fontWeight: "600" }}>Needs you</Text>
      </View>
    );
  }
  if (state === "blocked") {
    return (
      <View style={styles.needs} accessibilityLabel="Needs you">
        <View style={[styles.dot, { backgroundColor: t.c.blocked }]} />
        <Text style={{ color: t.c.blocked, fontSize: 12, fontWeight: "500" }}>Needs you</Text>
      </View>
    );
  }
  // finished, not yet seen: the desktop's circled check in its done colour
  if (state === "done") return <View accessibilityLabel="Done, not yet seen"><Icon name="circle-check" size={16} color={t.c.done} /></View>;
  return null;
}

const styles = StyleSheet.create({
  badge: { position: "absolute", borderRadius: 4, padding: 1 },
  needs: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
});
