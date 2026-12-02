import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";

/** A screen not built yet: its name, centred, on the app background. */
export function Placeholder({ title }: { title: string }) {
  return (
    <View style={styles.screen} accessibilityLabel={title}>
      <Text style={styles.title}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#080a0b" },
  title: { color: "#dededb", fontSize: 19, fontWeight: "600" },
});
