import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { Icon } from "./Icon";
import { useTheme } from "./theme";

export type Attachment = { name: string; path?: string; uploading?: boolean; error?: string };

/**
 * The box holds only what's typed: it grows a line at a time up to 5, then scrolls. Everything pressed sits on one row
 * under it, 34 px tall: the paperclip, the session's line (model, effort, mode, context) and send at the far right
 * (approved in the design deck, 2026-11-30).
 */
export const COMPOSER = { slot: 34, box: 44, line: 22, maxLines: 5 } as const;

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
      <View testID="composer-box" style={[styles.box, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <TextInput testID="composer-input" value={text} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.c.dim}
          multiline style={[styles.input, { color: t.c.foreground, fontFamily: t.font.ui }]} accessibilityLabel="Message" />
      </View>
      <View testID="composer-row" style={styles.row}>
        <Pressable testID="composer-attach" onPress={onAttach} accessibilityLabel="Attach" style={[styles.slot, { backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1 }]}>
          <Icon name="paperclip" size={18} />
        </Pressable>
        {line ?? <View style={{ flex: 1 }} />}
        <Pressable testID="composer-send" onPress={onSend} accessibilityLabel={working ? "Stop" : "Send"} disabled={!working && !canSend}
          style={[styles.slot, { backgroundColor: working ? t.c.foreground : canSend ? t.c.accent : t.c.hover }]}>
          <Icon name={working ? "stop-filled" : "arrow-up"} size={working ? 14 : 18} color={working ? t.c.background : canSend ? t.c.onAccent : t.c.idle} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, borderTopWidth: 1 },
  atts: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  att: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: 12, borderWidth: 1 },
  box: { minHeight: COMPOSER.box, borderRadius: COMPOSER.box / 2, borderWidth: 1, paddingHorizontal: 16, justifyContent: "center" },
  input: { minHeight: COMPOSER.box - 2, maxHeight: COMPOSER.line * COMPOSER.maxLines + 22, fontSize: 15, lineHeight: COMPOSER.line,
    paddingTop: 10, paddingBottom: 10, paddingHorizontal: 0, textAlignVertical: "center" },
  // the box's 8 px rhythm: 8 above the row, 8 between its items
  row: { flexDirection: "row", alignItems: "center", gap: 8, height: COMPOSER.slot, marginTop: 8 },
  slot: { width: COMPOSER.slot, height: COMPOSER.slot, borderRadius: COMPOSER.slot / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
