import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import type { VoiceErrorCode } from "harns-voice";
import { Text, TextInput } from "@/ui/Text";
import { Icon } from "./Icon";
import { useTheme } from "./theme";
import { useMotion } from "./motion/useMotion";
import { withSaid, type Recording } from "@/services/voice";

export type Attachment = { name: string; path?: string; uploading?: boolean; error?: string };

/**
 * One rounded card, as a chat app's: what's typed on top (a line at a time up to 5, then it scrolls), and inside it at
 * the bottom a row of 40 px icon buttons: the paperclip at the left; the session's (effort, mode, context) and send at
 * the right (approved in the design deck, 2026-11-30). With `dictate`, a mic: in send's place while the box is empty
 * (send would be greyed out there), beside Stop while the agent works (design deck, Voice, 2026-12-03). With
 * `record` the box itself listens (design deck, Voice in the box): the paperclip becomes ✕, the session's icons a
 * pulsing dot, waveform and timer (1:00 at most), send a ✓ that puts the words in the box and never sends them; then a
 * spinner in ✓'s place while Whisper writes them, ✕ still cancelling.
 */
/**
 * The chat screen's side gutter: the back arrow's and ⋯'s visible edges, the chip row and this box all line up on it.
 */
export const GUTTER = 16;

export const COMPOSER = { slot: 40, line: 22, maxLines: 5 } as const;

/** The longest dictation in the box: the recorder stops at 1:00 and ✓ comes by itself. */
export const DICTATION_CAP_MS = 60_000;
const BARS = 30;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export function Composer({ text, onChangeText, onSend, onQueue, onAttach, onRemove, working, attachments = [], placeholder = "Reply…", line, ready, busy, sendLabel = "Send", inputLabel = "Message", top, dictate, record, onError }: {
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
  /** Speech to text by another app (Hex's voice bar; services/voice): what was said goes into the box, never sent by itself. */
  dictate?: () => Promise<string | null>;
  /** Speech to text in the box, on this phone (services/voice phoneRecording); takes the mic over `dictate`. */
  record?: Recording;
  /** A line to show when dictation fails, with its code when on-phone dictation failed. */
  onError?: (message: string, code?: VoiceErrorCode) => void;
}) {
  const t = useTheme();
  const canSend = !busy && (ready ?? (text.trim().length > 0 || attachments.some((a) => a.path)));
  const [sendMenu, setSendMenu] = useState(false);
  // the text when what was said comes back (the speech app's sheet may have been open a while)
  const latest = useRef(text); latest.current = text;
  const [listening, setListening] = useState(false);
  const mic = (dictate || record) && !busy && !canSend ? (working ? "beside" : "instead") : null;
  // on-phone dictation: recording, then Whisper writing; `round` tells a late answer from an earlier, cancelled one
  const [phase, setPhaseState] = useState<"idle" | "recording" | "transcribing">("idle");
  const phaseRef = useRef(phase);
  const setPhase = (p: typeof phase) => { phaseRef.current = p; setPhaseState(p); };
  const round = useRef(0);
  const [sec, setSec] = useState(0);
  const levels = useSharedValue<number[]>(new Array(BARS).fill(0));
  const unlisten = useRef<(() => void) | null>(null);
  const quiet = () => { unlisten.current?.(); unlisten.current = null; };
  const finish = async () => {
    if (!record || phaseRef.current !== "recording") return;
    const mine = round.current;
    setPhase("transcribing"); quiet();
    try {
      const said = await record.stop();
      if (said && round.current === mine) onChangeText(withSaid(latest.current, said));
    } catch (e) {
      if (round.current === mine) onError?.((e as Error).message, (e as { code?: VoiceErrorCode }).code);
    } finally { if (round.current === mine) setPhase("idle"); }
  };
  const begin = async () => {
    if (!record || phaseRef.current !== "idle") return;
    const mine = ++round.current;
    levels.value = new Array(BARS).fill(0); setSec(0);
    setPhase("recording");
    unlisten.current = record.onLevel((level, ms) => {
      levels.value = [...levels.value.slice(1), level];
      setSec(Math.floor(ms / 1000));
      if (ms >= DICTATION_CAP_MS) void finish();
    });
    try { await record.start(); } catch (e) {
      if (round.current !== mine) return;
      quiet(); setPhase("idle");
      onError?.((e as Error).message, (e as { code?: VoiceErrorCode }).code);
    }
  };
  const cancel = () => { round.current++; quiet(); record?.cancel(); setPhase("idle"); };
  // leaving the chat drops a dictation under way
  useEffect(() => () => { if (phaseRef.current !== "idle") { quiet(); record?.cancel(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const listen = async () => {
    if (record) return void begin();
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
        {phase !== "idle" ? (
          <View testID="composer-row" style={styles.row}>
            <Pressable testID="composer-cancel" onPress={cancel} accessibilityRole="button" accessibilityLabel="Cancel dictation" style={styles.slot}>
              <Icon name="x" size={20} />
            </Pressable>
            <View testID="composer-rec" style={styles.rec} accessibilityLabel={phase === "recording" ? `Recording, ${clock(sec)}` : "Transcribing"}>
              {phase === "recording" ? <Pulse color={t.c.blocked} /> : null}
              <Wave levels={levels} still={phase === "transcribing"} color={t.c.barHigh} flat={t.c.border} />
              <Text testID="composer-timer" style={{ color: t.c.foreground, fontSize: 12.5, fontFamily: t.font.mono, fontVariant: ["tabular-nums"] }}>{clock(sec)}</Text>
            </View>
            {phase === "recording" ? (
              <Pressable testID="composer-done" onPress={() => void finish()} accessibilityRole="button" accessibilityLabel="Done dictating" accessibilityHint="Puts the words in the box"
                style={[styles.slot, { backgroundColor: t.c.accent }]}>
                <Icon name="check" size={20} color={t.c.onAccent} />
              </Pressable>
            ) : (
              <View testID="composer-transcribing" accessibilityLabel="Writing what you said" style={[styles.slot, { backgroundColor: t.c.hover }]}>
                <ActivityIndicator color={t.c.idle} />
              </View>
            )}
          </View>
        ) : <View testID="composer-row" style={styles.row}>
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
        </View>}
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

/** The recording dot, pulsing (still with Remove animations on). */
function Pulse({ color }: { color: string }) {
  const animate = useMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    if (animate) o.value = withRepeat(withTiming(0.45, { duration: 600 }), -1, true);
    return () => cancelAnimation(o);
  }, [animate, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View testID="composer-dot" style={[styles.dot, { backgroundColor: color }, style]} />;
}

/** The last 30 levels as bars, newest at the right, moved by the recorder's level (~20 a second) on the UI thread. */
function Wave({ levels, still, color, flat }: { levels: SharedValue<number[]>; still: boolean; color: string; flat: string }) {
  return (
    <View style={styles.wave}>
      {Array.from({ length: BARS }, (_, i) => <Bar key={i} i={i} levels={levels} still={still} color={still ? flat : color} />)}
    </View>
  );
}

function Bar({ i, levels, still, color }: { i: number; levels: SharedValue<number[]>; still: boolean; color: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: still ? 0.1 : withTiming(Math.max(0.1, levels.value[i] ?? 0), { duration: 80 }) }] }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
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
  rec: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  wave: { flex: 1, minWidth: 0, height: 24, flexDirection: "row", alignItems: "center", gap: 2, overflow: "hidden" },
  bar: { flex: 1, maxWidth: 3, height: "100%", borderRadius: 2 },
  slot: { width: COMPOSER.slot, height: COMPOSER.slot, borderRadius: COMPOSER.slot / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
