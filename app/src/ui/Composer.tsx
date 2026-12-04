import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { Icon } from "./Icon";
import { useTheme } from "./theme";
import { withSaid } from "@/services/voice";

export type Attachment = { name: string; path?: string; uploading?: boolean; error?: string };

/**
 * One rounded card, as a chat app's: what's typed on top (a line at a time up to 5, then it scrolls), and inside it at
 * the bottom a row of 40 px icon buttons: the paperclip at the left; the session's (effort, mode, context) and send at
 * the right (approved in the design deck, 2026-11-30). With `dictate`, a mic: in send's place while the box is empty
 * (send would be greyed out there), beside Stop while the agent works (design deck, Voice, 2026-12-03).
 */
/**
 * The chat screen's side gutter: the back arrow's and ⋯'s visible edges, the chip row and this box all line up on it.
 */
export const GUTTER = 16;

export const COMPOSER = { slot: 40, line: 22, maxLines: 5 } as const;

export function Composer({ text, onChangeText, onSend, onQueue, onAttach, onRemove, working, attachments = [], placeholder = "Reply…", line, ready, busy, sendLabel = "Send", inputLabel = "Message", top, dictate, onError }: {
  text: string; onChangeText: (s: string) => void; onSend: () => void; onAttach?: () => void; onRemove?: (name: string) => void; working?: boolean;
  attachments?: Attachment[]; placeholder?: string;
  /** The session's line between the paperclip and send (SessionRow). */
  line?: ReactNode;
  /** Long-pressing send offers to hold the message until the agent's turn ends (the desktop's Alt+Enter). */
  onQueue?: () => void;
  /** Whether send is allowed, when more than text decides it (New agent also needs a folder). */
  ready?: boolean;
  /** Sending is under way: a spinner in send. */
  busy?: boolean;
  sendLabel?: string;
  inputLabel?: string;
  /** Shown inside the box above the text (the messages queued for after this turn). */
  top?: ReactNode;
  /** Speech to text (services/voice): what was said goes into the box, never sent by itself. */
  dictate?: () => Promise<string | null>;
  /** A line to show when dictation fails. */
  onError?: (message: string) => void;
}) {
  const t = useTheme();
  const canSend = !busy && (ready ?? (text.trim().length > 0 || attachments.some((a) => a.path)));
  const [sendMenu, setSendMenu] = useState(false);
  // the text when what was said comes back (the speech app's sheet may have been open a while)
  const latest = useRef(text); latest.current = text;
  const [listening, setListening] = useState(false);
  const mic = dictate && !busy && !canSend ? (working ? "beside" : "instead") : null;
  const listen = async () => {
    if (!dictate || listening) return;
    setListening(true);
    try {
      const said = await dictate();
      if (said) onChangeText(withSaid(latest.current, said));
    } catch (e) {
      onError?.((e as Error).message);
    } finally { setListening(false); }
  };
  const micButton = (instead: boolean) => (
    <Pressable testID="composer-mic" onPress={() => void listen()} accessibilityRole="button" accessibilityLabel="Dictate" disabled={listening}
      style={[styles.slot, instead && { backgroundColor: t.c.selected }]}>
      <Icon name="mic" size={20} color={t.c.foreground} />
    </Pressable>
  );
  return (
    <View testID="composer" style={[styles.wrap, { backgroundColor: t.c.background, borderTopColor: t.c.lineSoft }]}>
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
        {top}
        <TextInput testID="composer-input" value={text} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.c.dim}
          multiline style={[styles.input, { color: t.c.foreground, fontFamily: t.font.ui }]} accessibilityLabel={inputLabel} />
        <View testID="composer-row" style={styles.row}>
          {onAttach ? (
            <Pressable testID="composer-attach" onPress={onAttach} accessibilityLabel="Attach" style={styles.slot}>
              <Icon name="paperclip" size={20} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }} />
          {line}
          {mic === "beside" ? micButton(false) : null}
          {mic === "instead" ? micButton(true) : <Pressable testID="composer-send" onPress={onSend} accessibilityLabel={working ? "Stop" : sendLabel} disabled={!working && !canSend}
            onLongPress={onQueue && canSend ? () => setSendMenu(true) : undefined} accessibilityHint={onQueue ? "Long press to queue it for after this turn" : undefined}
            style={[styles.slot, { backgroundColor: working ? t.c.foreground : canSend ? t.c.accent : t.c.hover }]}>
            {busy ? <ActivityIndicator color={t.c.idle} /> : <Icon name={working ? "stop-filled" : "arrow-up"} size={working ? 14 : 20} color={working ? t.c.background : canSend ? t.c.onAccent : t.c.idle} />}
          </Pressable>}
        </View>
      </View>
      {sendMenu && (
        <Modal transparent animationType="fade" onRequestClose={() => setSendMenu(false)} statusBarTranslucent>
          <Pressable style={styles.scrim} onPress={() => setSendMenu(false)} accessibilityLabel="Close" />
          <View style={[styles.menu, { backgroundColor: t.c.raised, borderColor: t.c.border }]} accessibilityLabel="Send options">
            <Pressable onPress={() => { setSendMenu(false); onSend(); }} accessibilityRole="button" accessibilityLabel="Send now"
              style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: t.c.selected }]}>
              <Icon name="arrow-up" size={18} color={t.c.foreground} />
              <Text style={{ color: t.c.foreground, fontSize: 15 }}>Send now</Text>
            </Pressable>
            <Pressable onPress={() => { setSendMenu(false); onQueue?.(); }} accessibilityRole="button" accessibilityLabel="Queue after this turn"
              style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: t.c.selected }]}>
              <Icon name="clock" size={18} color={t.c.foreground} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.c.foreground, fontSize: 15 }}>Queue after this turn</Text>
                <Text style={{ color: t.c.idle, fontSize: 12 }}>When the agent is done</Text>
              </View>
            </Pressable>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: GUTTER, paddingTop: 10, paddingBottom: 10, borderTopWidth: 1 },
  atts: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  att: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: 12, borderWidth: 1 },
  box: { borderRadius: 26, borderWidth: 1, paddingTop: 10, paddingHorizontal: 6, paddingBottom: 6 },
  input: { maxHeight: COMPOSER.line * COMPOSER.maxLines + 12, fontSize: 15, lineHeight: COMPOSER.line, paddingTop: 2, paddingBottom: 8, paddingHorizontal: 12, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 4, height: COMPOSER.slot },
  scrim: { flex: 1 },
  // above the send button, at the screen's bottom right
  menu: { position: "absolute", right: 12, bottom: 96, minWidth: 260, borderRadius: 16, borderWidth: 1, paddingVertical: 6, elevation: 8 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 8 },
  slot: { width: COMPOSER.slot, height: COMPOSER.slot, borderRadius: COMPOSER.slot / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
