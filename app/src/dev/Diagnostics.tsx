import Constants from "expo-constants";
import { ScrollView, StyleSheet, Text } from "react-native";
import { DEV_ENDPOINTS, EMULATOR_HOST } from "./endpoints";

/** Debug-only facts the cloud flows read from the screen (never in a release build). */
export default function Diagnostics() {
  const rows: [string, string][] = [
    ["app", `${Constants.expoConfig?.name} ${Constants.expoConfig?.version}`],
    ["sdk", String(Constants.expoConfig?.sdkVersion ?? "")],
    ["dev endpoints", Object.entries(DEV_ENDPOINTS).map(([n, p]) => `${n}=${EMULATOR_HOST}:${p}`).join(" ")],
  ];
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} accessibilityLabel="Diagnostics">
      {rows.map(([k, v]) => (
        <Text key={k} style={styles.row} selectable>{`${k}: ${v}`}</Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#080a0b" },
  body: { padding: 20, gap: 8 },
  row: { color: "#dededb", fontFamily: "monospace", fontSize: 12 },
});
