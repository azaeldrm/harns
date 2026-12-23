import { useEffect } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { startOver } from "@/storage/mmkv";
import { Text } from "@/ui/Text";

/**
 * Shown instead of harns when its encrypted settings can't be read (src/storage/sealed.ts): nothing is reset unless the
 * person says so. Drawn without the theme and fonts, which are settings too.
 */
export function DamagedScreen({ onShown }: { onShown: () => void }) {
  useEffect(onShown, [onShown]);
  const ask = () => Alert.alert("Start over?", "You will add your machines and settings again. The damaged data is kept on this phone.", [
    { text: "Cancel", style: "cancel" },
    { text: "Start over", style: "destructive", onPress: startOver },
  ]);
  return (
    <View style={styles.screen} accessibilityLabel="Settings damaged">
      <Text style={styles.title}>Settings damaged</Text>
      <Text style={styles.text}>harns can't read its saved machines and settings. A program on this phone may have changed or deleted them. Nothing was reset, and your agents on other machines keep running.</Text>
      <Text style={styles.text}>Start over closes harns. Open it again to add your machines.</Text>
      <Pressable accessibilityRole="button" onPress={ask} style={styles.button}><Text style={styles.label}>Start over</Text></Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", gap: 14, padding: 28, backgroundColor: "#080a0b" },
  title: { color: "#dededb", fontSize: 22, fontWeight: "600" },
  text: { color: "#a9a9a4", fontSize: 15, lineHeight: 22 },
  button: { alignSelf: "flex-start", marginTop: 10, paddingHorizontal: 20, height: 46, justifyContent: "center", borderRadius: 23, borderWidth: 1, borderColor: "#4a4d4f" },
  label: { color: "#dededb", fontSize: 15, fontWeight: "600" },
});
