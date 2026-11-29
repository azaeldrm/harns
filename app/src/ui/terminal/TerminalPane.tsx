import { Text, View } from "react-native";
import { useTheme } from "../theme";

/** The agent's live terminal (Step 10 wires the native Termux view and hc's attach stream here). */
export function TerminalPane({ machine, address }: { machine: string; address: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.canvas, padding: 16 }} accessibilityLabel="Terminal">
      <Text style={{ color: t.c.idle, fontFamily: t.font.mono, fontSize: 12 }}>{machine}/{address}</Text>
    </View>
  );
}
