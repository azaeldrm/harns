import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/ui/Text";
import { Icon } from "../Icon";
import { useTheme } from "../theme";

/** How long "Copied" stays, as on the desktop. */
export const COPIED_MS = 1500;

/** A tap copies `text`; the icon is a check, with "Copied" beside it, for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useTheme();
  const [copied, setCopied] = useState(0); // when, so copying again starts the moment over
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = () => void Clipboard.setStringAsync(text).then(() => setCopied(Date.now()), () => {});
  return (
    <Pressable onPress={copy} accessibilityRole="button" accessibilityLabel={copied ? "Copied" : label} hitSlop={8} style={styles.button}>
      {copied ? <Text style={{ color: t.c.foreground, fontSize: 11.5 }}>Copied</Text> : null}
      <Icon name={copied ? "check" : "copy"} size={14} color={copied ? t.c.foreground : t.c.dim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 28, height: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
});
