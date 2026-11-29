import { ScrollView, StyleSheet, Text } from "react-native";
import { MachinesSettings } from "@/ui/screens/MachinesSettings";
import { useTheme } from "@/ui/theme";

export default function SettingsScreen() {
  const t = useTheme();
  return (
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={styles.body} accessibilityLabel="Settings">
      <Text style={[styles.title, { color: t.c.foreground, fontFamily: t.font.uiSemibold }]}>Settings</Text>
      <Text style={[styles.h, { color: t.c.idle }]}>Machines</Text>
      <MachinesSettings />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, paddingTop: 56, gap: 8 },
  title: { fontSize: 19, marginBottom: 6 },
  h: { fontSize: 12, marginTop: 12 },
});
