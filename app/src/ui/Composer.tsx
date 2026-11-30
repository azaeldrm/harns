import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { Icon } from "./Icon";
import { useTheme } from "./theme";

export type Attachment = { name: string; path?: string; uploading?: boolean; error?: string };

/**
 * One rounded card, as a chat app's: what's typed on top (a line at a time up to 5, then it scrolls), and inside it at
 * the bottom a row of 40 px icon buttons: the paperclip at the left; the session's (effort, mode, context) and send at
 * the right (approved in the design deck, 2026-11-30).
 */
export const COMPOSER = { slot: 40, line: 22, maxLines: 5 } as const;

export function Composer({ text, onChangeText, onSend, onAttach, onRemove, working, attachments = [], placeholder = "Reply…", line }: {
  text: string; onChangeText: (s: string) => void; onSend: () => void; onAttach: () => void; onRemove?: (name: string) => void; working?: boolean;
  attachments?: Attachment[]; placeholder?: string;
  /** The session's line between the paperclip and send (SessionRow). */
  line?: ReactNode;
}) {
  const t = useTheme();
  const canSend = text.trim().length > 0 || attachments.some((a) => a.path);
  return (
    <View style={[styles.wrap, { backgroundColor: t.c.background, borderTopColor: t.c.lineSoft }]}>
      {attachments.length > 0 && (
        <View style={styles.atts} testID="composer-attachments">
          {attachments.map((a) => (
            <View key={a.name} style={[styles.att, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
              <Icon name="file" size={15} color={a.error ? t.c.blocked : undefined} />
              <Text numberOfLines={1} accessibilityLabel={`attachment ${a.name}`} style={{ color: a.error ? t.c.blocked : a.uploading ? t.c.idle : t.c.foreground, fontSize: 12.5, fontWeight: "500", maxWidth: 220 }}>
                {a.error ? `${a.name}: not sent (${a.error})` : a.uploading ? `${a.name}…` : a.path ?? a.name}
              </Text>
              {onRemove && !a.uploading ? (
                <Pressable onPress={() => onRemove(a.name)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${a.name}`}>
                  <Icon name="x" size={14} />
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      )}
      {/* one card: what's typed on top, its buttons inside it at the bottom (attach left; the session's, then send, right) */}
      <View testID="composer-box" style={[styles.box, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <TextInput testID="composer-input" value={text} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.c.dim}
          multiline style={[styles.input, { color: t.c.foreground, fontFamily: t.font.ui }]} accessibilityLabel="Message" />
        <View testID="composer-row" style={styles.row}>
          <Pressable testID="composer-attach" onPress={onAttach} accessibilityLabel="Attach" style={styles.slot}>
            <Icon name="paperclip" size={20} />
          </Pressable>
          <View style={{ flex: 1 }} />
          {line}
          <Pressable testID="composer-send" onPress={onSend} accessibilityLabel={working ? "Stop" : "Send"} disabled={!working && !canSend}
            style={[styles.slot, { backgroundColor: working ? t.c.foreground : canSend ? t.c.accent : t.c.hover }]}>
            <Icon name={working ? "stop-filled" : "arrow-up"} size={working ? 14 : 20} color={working ? t.c.background : canSend ? t.c.onAccent : t.c.idle} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, borderTopWidth: 1 },
  atts: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  att: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: 12, borderWidth: 1 },
  box: { borderRadius: 26, borderWidth: 1, paddingTop: 10, paddingHorizontal: 6, paddingBottom: 6 },
  input: { maxHeight: COMPOSER.line * COMPOSER.maxLines + 12, fontSize: 15, lineHeight: COMPOSER.line, paddingTop: 2, paddingBottom: 8, paddingHorizontal: 12, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 4, height: COMPOSER.slot },
  slot: { width: COMPOSER.slot, height: COMPOSER.slot, borderRadius: COMPOSER.slot / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
