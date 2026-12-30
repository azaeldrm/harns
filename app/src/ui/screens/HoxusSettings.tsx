import { Alert, Pressable, StyleSheet, View } from "react-native";
import { HarnsBridge } from "harns-bridge";
import { Text } from "@/ui/Text";
import { Group, Toggle } from "@/ui/components";
import { hoxusLine, shortKey, useHoxusAccess } from "@/ui/screens/settings-sections";
import { useTheme } from "@/ui/theme";

export { hoxusLine, shortKey };

/** Settings → Voice assistant: lets Hoxus on this phone call harns, pinned to the key it's signed with. Off until turned on here. */
export function HoxusSettings({ first }: { first?: boolean } = {}) {
  const t = useTheme();
  const { access, setAccess, check } = useHoxusAccess();
  const { line, changed } = hoxusLine(access);
  const allow = () => {
    try { setAccess(HarnsBridge.allow()); } catch { check(); } // uninstalled meanwhile: the row says so
  };
  const allowAgain = () => Alert.alert("Allow this Hoxus?", `It's signed with another key: ${access.installed ? shortKey(access.installed) : ""}. Only accept this if you installed a different build of Hoxus.`, [
    { text: "Cancel", style: "cancel" }, { text: "Allow", style: "destructive", onPress: allow }]);
  const off = !access.installed && !access.pinned;
  return (
    <Group first={first} label="Voice assistant settings">
      <View style={styles.row}>
        <View style={styles.words}>
          <Text style={{ color: off && t.eink ? t.c.dim : t.c.foreground, fontSize: 14.5, opacity: off && !t.eink ? 0.4 : 1 }}>Allow Hoxus voice control</Text>
          <Text style={{ color: changed ? t.c.blocked : t.c.idle, fontSize: 12 }}>{line}</Text>
        </View>
        {off ? null : <Toggle label="Allow Hoxus voice control" value={Boolean(access.pinned)} onChange={(on) => (on ? allow() : setAccess(HarnsBridge.revoke()))} />}
      </View>
      {changed ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Allow the installed Hoxus" onPress={allowAgain}>
          <Text style={[styles.again, { color: t.c.accent, textDecorationLine: t.eink ? "underline" : "none" }]}>Allow the installed Hoxus…</Text>
        </Pressable>
      ) : null}
    </Group>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 12 },
  words: { flex: 1, paddingRight: 12 },
  again: { fontSize: 13.5, paddingHorizontal: 12, paddingVertical: 14 },
});
