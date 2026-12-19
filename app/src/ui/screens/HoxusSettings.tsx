import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { HarnsBridge, type BridgeAccess } from "harns-bridge";
import { Text } from "@/ui/Text";
import { Group, Toggle } from "@/ui/components";
import { useTheme } from "@/ui/theme";

/** A fingerprint short enough to compare by eye: its first and last eight digits. */
export const shortKey = (sha: string) => `${sha.slice(0, 8)}…${sha.slice(-8)}`.toUpperCase();

/** What the row says under its label, and whether the Hoxus allowed is no longer the one installed. */
export function hoxusLine({ installed, pinned }: BridgeAccess): { line: string; changed: boolean } {
  if (!installed) return { line: pinned ? "Hoxus isn't installed any more" : "Hoxus isn't installed on this phone", changed: false };
  if (!pinned) return { line: "It could see, message, start and close agents on every machine", changed: false };
  if (installed !== pinned) return { line: `Refused: the installed Hoxus is signed with another key (${shortKey(installed)}) than the one allowed (${shortKey(pinned)})`, changed: true };
  return { line: `Only the Hoxus signed with key ${shortKey(pinned)}`, changed: false };
}

/** Settings → Voice assistant: lets Hoxus on this phone call harns, pinned to the key it's signed with. Off until turned on here. */
export function HoxusSettings() {
  const t = useTheme();
  const [access, setAccess] = useState<BridgeAccess>(() => HarnsBridge.access());
  const check = useCallback(() => setAccess(HarnsBridge.access()), []);
  // Hoxus may be installed, updated or removed while harns is behind it
  useFocusEffect(check);
  useEffect(() => { const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); }); return () => sub.remove(); }, [check]);
  const { line, changed } = hoxusLine(access);
  const allow = () => {
    try { setAccess(HarnsBridge.allow()); } catch { check(); } // uninstalled meanwhile: the row says so
  };
  const allowAgain = () => Alert.alert("Allow this Hoxus?", `It's signed with another key: ${access.installed ? shortKey(access.installed) : ""}. Only accept this if you installed a different build of Hoxus.`, [
    { text: "Cancel", style: "cancel" }, { text: "Allow", style: "destructive", onPress: allow }]);
  const off = !access.installed && !access.pinned;
  return (
    <Group label="Voice assistant settings">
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
