import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Animated, { cancelAnimation, Easing, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import type { VoiceErrorCode } from "harns-voice";
import { Text, TextInput } from "@/ui/Text";
import { Icon } from "./Icon";
import { InChatFont, useTheme } from "./theme";
import { useMotion } from "./motion/useMotion";
import { Busy, FLAT } from "./still";
import { useKeyboardReady, useKeys, useTaking, useTakingEnter } from "@/services/keys";
import { boxKey } from "./chat/keys";
import { insertSaid, type Recording } from "@/services/voice";
import { background } from "@/services/background";

export type Attachment = { name: string; path?: string; uploading?: boolean; error?: string };

/**
 * One rounded card, as a chat app's: what's typed on top (a line at a time up to 5, then it scrolls), and inside it at
 * the bottom a row of 40 px icon buttons, all grey: the paperclip at the left; the session's (model, effort and mode, context) and send at
 * the right (approved in the design deck, 2026-11-30). With `record`, a mic: in send's place while the box is empty
 * (send would be greyed out there), beside send once there's something to send (it slides out of send's slot to the
 * left, and back when the box empties: design deck, Voice while typing, 2026-12-04), beside Stop while the agent works
 * (design deck, Voice, 2026-12-03); the box itself listens (design deck, Voice in the box): the paperclip becomes ✕,
 * the session's icons a pulsing dot, waveform and timer (1:00 at most), send a ✓ that puts the words where the cursor
 * was (never sent unless `sendSaid` is on); then a spinner in ✓'s place while the model writes them, ✕ still cancelling.
 * With `oneRow` (a phone on its side) the buttons, paperclip first, sit at the text's right instead of under it.
 */
/**
 * The chat screen's side gutter: the back arrow's and ⋯'s visible edges, the chip row and this box all line up on it.
 */
export const GUTTER = 16;

export const COMPOSER = { slot: 40, line: 22, maxLines: 5 } as const;

/** Holding send, the finger queues once it's above the composer, where the Queue pill is; this far up from where it
 * was held when the composer's top isn't known yet. */
export const QUEUE_REACH = 44;

/** The longest dictation in the box: the recorder stops at 1:00 and ✓ comes by itself. */
export const DICTATION_CAP_MS = 60_000;
/** How long Enter waits for the text typed just before it. */
export const ENTER_AFTER_MS = 30;
/** The waveform's bars and the space between them: as many as fit its width. */
const BAR = 3, BAR_GAP = 2;
export const barsIn = (width: number) => Math.max(0, Math.floor((width + BAR_GAP) / (BAR + BAR_GAP)));
/** The last `n` levels, silence before the first. */
export const lastLevels = (levels: number[], n: number) => (n > 0 ? [...new Array<number>(n).fill(0), ...levels].slice(-n) : []);
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export function Composer({ text, onChangeText, onSend, onQueue, onAttach, onPasteImage, onRemove, working, attachments = [], placeholder = "Reply…", line, ready, busy, sendLabel = "Send", inputLabel = "Message", top, record, onError, sendSaid, oneRow, gutter = GUTTER }: {
  text: string; onChangeText: (s: string) => void; onSend: (text?: string) => void; onAttach?: () => void; onRemove?: (name: string) => void; working?: boolean;
  attachments?: Attachment[]; placeholder?: string;
  /** The session's line between the paperclip and send (SessionRow). */
  line?: ReactNode;
  /** Attaches the clipboard's image (Ctrl+V while it holds one). */
  onPasteImage?: () => void;
  /** Holding send and sliding up, or Alt+Enter as on the desktop, holds the message until the agent's turn ends. */
  onQueue?: () => void;
  /** Whether send is allowed, when more than text decides it (New agent also needs a folder). */
  ready?: boolean;
  /** Sending is under way: a spinner in send. */
  busy?: boolean;
  sendLabel?: string;
  inputLabel?: string;
  /** Shown inside the box above the text (the messages queued for after this turn). */
  top?: ReactNode;
  /** Speech to text in the box, on this phone (services/voice phoneRecording). */
  record?: Recording;
  /** A line to show when dictation fails, with its code when on-phone dictation failed. */
  onError?: (message: string, code?: VoiceErrorCode) => void;
  /** Send what was said as soon as it's written, with what was already in the box (Settings › Voice input). */
  sendSaid?: boolean;
  /** The text and its buttons side by side, for a window with little height. */
  oneRow?: boolean;
  /** The space at each side of the box: more than GUTTER where the chat is a centred column. */
  gutter?: number;
}) {
  const t = useTheme();
  const canSend = !busy && (ready ?? (text.trim().length > 0 || attachments.some((a) => a.path)));
  // holding send: a Queue pill just above the composer, `near` once the finger has slid up onto it; letting go there
  // queues. Drawn in the composer's own view, not a Modal, so the text keeps focus and the keyboard stays up.
  const [slide, setSlide] = useState<{ near: boolean } | null>(null);
  const slideRef = useRef<{ from: number; near: boolean; on: boolean; top?: number }>({ from: 0, near: false, on: false });
  const wrap = useRef<ComponentRef<typeof View>>(null);
  const motion = useMotion();
  const holdSend = () => {
    slideRef.current = { ...slideRef.current, near: false, on: true, top: undefined };
    // the composer's top on screen, in the touch's coordinates: above it is the pill
    wrap.current?.measure?.((_x, _y, _w, h, _px, pageY) => { if (h > 0 && slideRef.current.on) slideRef.current.top = pageY; });
    setSlide({ near: false });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };
  const sendTouch = {
    onTouchStart: (e: GestureResponderEvent) => { slideRef.current = { from: e.nativeEvent.pageY, near: false, on: false }; },
    onTouchMove: (e: GestureResponderEvent) => {
      const s = slideRef.current;
      if (!s.on) return;
      const y = e.nativeEvent.pageY;
      const near = s.top != null ? y < s.top : s.from - y >= QUEUE_REACH;
      if (near !== s.near) { s.near = near; setSlide({ near }); if (near) void Haptics.selectionAsync().catch(() => {}); }
    },
    onTouchEnd: () => {
      const s = slideRef.current;
      slideRef.current = { from: 0, near: false, on: false };
      if (!s.on) return;
      setSlide(null);
      if (s.near) onQueue?.();
    },
    onTouchCancel: () => { slideRef.current = { from: 0, near: false, on: false }; setSlide(null); },
  };
  // the text when what was said comes back
  const latest = useRef(text); latest.current = text;
  const hasMic = Boolean(record) && !busy;
  const mic = hasMic ? (working || canSend ? "beside" : "instead") : null;
  // where the cursor is, and was when the mic was tapped: what was said goes in there
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const selection = useRef<{ start: number; end: number } | undefined>(undefined);
  const at = useRef<{ start: number; end: number } | undefined>(undefined);
  // what the screen handed over last: words come back long after ✓ was tapped (attachments may have changed meanwhile)
  const live = useRef({ onChangeText, onSend, sendSaid });
  useLayoutEffect(() => { live.current = { onChangeText, onSend, sendSaid }; });
  // how the keyboard ended this dictation, whatever the setting says: Enter sends it, Shift+Enter keeps it to edit
  const then = useRef<"send" | "keep" | null>(null);
  const put = (said: string) => {
    const { text: next, cursor } = insertSaid(latest.current, said, at.current);
    live.current.onChangeText(next);
    if (then.current ? then.current === "send" : live.current.sendSaid) return void live.current.onSend(next);
    selection.current = { start: cursor, end: cursor };
    setTimeout(() => input.current?.setSelection?.(cursor, cursor), 0);
  };
  // on-phone dictation: recording, then the model writing; `round` tells a late answer from an earlier, cancelled one
  const [phase, setPhaseState] = useState<"idle" | "recording" | "transcribing">("idle");
  const phaseRef = useRef(phase);
  const setPhase = (p: typeof phase) => { phaseRef.current = p; setPhaseState(p); };
  const round = useRef(0);
  const [sec, setSec] = useState(0);
  // one level a bar, kept to as many as the waveform has room for
  const levels = useSharedValue<number[]>([]);
  const [bars, setBars] = useState(0);
  const barsRef = useRef(0);
  const fitWave = (width: number) => { const n = barsIn(width); barsRef.current = n; setBars(n); levels.value = lastLevels(levels.value, n); };
  const unlisten = useRef<(() => void) | null>(null);
  const quiet = () => { unlisten.current?.(); unlisten.current = null; };
  // the recorder in use, for cleanup after the prop changed; and the start under way, which ✓ waits for (until it's
  // done there's nothing native to stop, and a start finishing later would record with no controls on screen)
  const recRef = useRef(record); recRef.current = record;
  const starting = useRef<Promise<void> | null>(null);
  const finish = async () => {
    if (!record || phaseRef.current !== "recording") return;
    const mine = round.current;
    setPhase("transcribing"); quiet();
    try {
      const began = await (starting.current?.then(() => true, () => false) ?? true);
      if (!began || round.current !== mine) return;
      const said = await record.stop();
      if (said && round.current === mine) put(said);
    } catch (e) {
      if (round.current === mine) onError?.((e as Error).message, (e as { code?: VoiceErrorCode }).code);
    } finally { if (round.current === mine) setPhase("idle"); }
  };
  const begin = async () => {
    if (!record || phaseRef.current !== "idle") return;
    const mine = ++round.current;
    then.current = null;
    levels.value = lastLevels([], barsRef.current); setSec(0);
    setPhase("recording");
    unlisten.current = record.onLevel((level, ms) => {
      levels.value = lastLevels([...levels.value, level], barsRef.current);
      setSec(Math.floor(ms / 1000));
      if (ms >= DICTATION_CAP_MS) background(finish());
    });
    const started = record.start();
    starting.current = started;
    try {
      await started;
      // ✕, or leaving the chat, while the start was under way (Android's microphone prompt): stop what it began
      if (round.current !== mine) record.cancel();
    } catch (e) {
      if (round.current !== mine) return;
      quiet(); setPhase("idle");
      onError?.((e as Error).message, (e as { code?: VoiceErrorCode }).code);
    } finally { if (starting.current === started) starting.current = null; }
  };
  const cancel = () => { round.current++; quiet(); record?.cancel(); setPhase("idle"); };
  // leaving the chat drops a dictation under way
  useEffect(() => () => { round.current++; if (phaseRef.current !== "idle") { quiet(); recRef.current?.cancel(); } }, []);
  const listen = () => {
    // the cursor, unless the box was never touched (then the end)
    at.current = selection.current && selection.current.end <= latest.current.length ? selection.current : undefined;
    if (record) background(begin());
  };
  // a hardware keyboard: the box is ready to type in when its screen comes up (without one, that would bring up the
  // on-screen keyboard), the keys do what its buttons do (Enter never what Stop does)
  useKeyboardReady(() => input.current?.focus());
  useTaking("voice", hasMic);
  useTaking("paste", Boolean(onPasteImage));
  useTaking("recording", phase !== "idle");
  const boxFocused = useTakingEnter();
  const now = useRef({ send: () => {}, queue: () => {} });
  now.current = { send: () => { if (canSend) onSend(); }, queue: () => { if (canSend) onQueue?.(); } };
  useKeys((key) => {
    const does = boxKey(key, { phase: phaseRef.current, canSend });
    switch (does) {
      // the last letters typed reach JS on their own way, maybe just after the key
      case "send": case "queue": setTimeout(() => now.current[does](), ENTER_AFTER_MS); break;
      case "paste": onPasteImage?.(); break;
      case "record": listen(); break;
      case "endAndSend": case "endAndKeep": then.current = does === "endAndSend" ? "send" : "keep"; background(finish()); break;
      case "cancel": cancel(); break;
    }
    return does !== null;
  }, true);
  const micButton = (instead: boolean) => (
    <Pressable testID="composer-mic" onPress={listen} accessibilityRole="button" accessibilityLabel="Dictate"
      style={[styles.slot, instead && { backgroundColor: t.c.accent }]}>
      {/* in send's slot it keeps send's look; beside it, grey like the row's other buttons */}
      <Icon name="mic" size={20} color={instead ? t.c.onAccent : t.c.idle} />
    </Pressable>
  );
  return (
    <View ref={wrap} testID="composer" style={[styles.wrap, oneRow && styles.give, { paddingHorizontal: gutter, backgroundColor: t.c.background, borderTopColor: t.c.lineSoft }]}>
      {slide && (
        <Animated.View testID="composer-queue-target" pointerEvents="none" entering={motion ? FadeInDown.duration(140) : undefined} exiting={motion ? FadeOut.duration(100) : undefined}
          accessibilityLabel={slide.near ? "Let go to queue" : "Slide up to queue"}
          style={[styles.queueTarget, { right: gutter + 6, backgroundColor: slide.near ? t.c.accent : t.c.raised, borderColor: slide.near ? t.c.accent : t.c.border }, t.eink && FLAT]}>
          <Icon name="clock" size={16} color={slide.near ? t.c.onAccent : t.c.foreground} />
          <Text numberOfLines={1} style={{ color: slide.near ? t.c.onAccent : t.c.foreground, fontSize: 13.5, fontWeight: "500" }}>{slide.near ? "Let go to queue" : "Slide up to queue"}</Text>
        </Animated.View>
      )}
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
      <View testID="composer-box" style={[styles.box, oneRow && styles.boxOneRow, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        {top}
        {/* the same views either way, so turning the phone keeps the text's focus, its cursor and a dictation under way */}
        <View testID="composer-body" style={oneRow && styles.body}>
          {/* New agent's box too, outside a chat: what's typed is in the Chat font there as well */}
          <InChatFont>
            <TextInput ref={input} testID="composer-input" value={text} onSelectionChange={(e) => { selection.current = e.nativeEvent.selection; }} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.c.dim}
              multiline onFocus={() => boxFocused(true)} onBlur={() => boxFocused(false)} style={[styles.input, oneRow && styles.inputOneRow, { color: t.c.foreground }]} accessibilityLabel={inputLabel} />
          </InChatFont>
          {phase !== "idle" ? (
            <View testID="composer-row" style={[styles.row, oneRow && styles.recOneRow]}>
              <Pressable testID="composer-cancel" onPress={cancel} accessibilityRole="button" accessibilityLabel="Cancel dictation" style={styles.slot}>
                <Icon name="x" size={20} />
              </Pressable>
              <View testID="composer-rec" style={styles.rec} accessibilityLabel={phase === "recording" ? `Recording, ${clock(sec)}` : "Transcribing"}>
                {t.eink ? (
                  // E Ink: words and a dot, redrawn once a second; no waveform
                  <>
                    {phase === "recording" ? <View testID="composer-dot" style={[styles.dot, { backgroundColor: t.c.foreground }]} /> : null}
                    <Text testID="composer-timer" style={{ color: t.c.foreground, fontSize: 14, fontVariant: ["tabular-nums"] }}>{`${phase === "recording" ? "Recording" : "Transcribing…"} ${clock(sec)}`}</Text>
                  </>
                ) : (
                  <>
                    {phase === "recording" ? <Pulse color={t.c.blocked} /> : null}
                    <Wave levels={levels} bars={bars} onWidth={fitWave} still={phase === "transcribing"} color={t.c.barHigh} flat={t.c.border} />
                    <Text testID="composer-timer" style={{ color: t.c.foreground, fontSize: 12.5, fontVariant: ["tabular-nums"] }}>{clock(sec)}</Text>
                  </>
                )}
              </View>
              {phase === "recording" ? (
                <Pressable testID="composer-done" onPress={() => background(finish())} accessibilityRole="button" accessibilityLabel="Done dictating" accessibilityHint="Puts the words in the box"
                  style={[styles.slot, { backgroundColor: t.c.accent }]}>
                  <Icon name="check" size={20} color={t.c.onAccent} />
                </Pressable>
              ) : (
                <View testID="composer-transcribing" accessibilityLabel="Writing what you said" style={[styles.slot, { backgroundColor: t.c.hover }, t.eink && styles.clear]}>
                  <Busy color={t.c.idle} />
                </View>
              )}
            </View>
          ) : <View testID="composer-row" style={[styles.row, oneRow && styles.rowOneRow]}>
            {onAttach ? (
              <Pressable testID="composer-attach" onPress={onAttach} accessibilityLabel="Attach" style={styles.slot}>
                <Icon name="paperclip" size={20} />
              </Pressable>
            ) : null}
            {oneRow ? null : <View style={{ flex: 1 }} />}
            {line}
            {hasMic ? <SlideMic shown={mic === "beside"}>{mic === "beside" ? micButton(false) : <View style={styles.slot}><Icon name="mic" size={20} color={t.c.idle} /></View>}</SlideMic> : null}
            {mic === "instead" ? micButton(true) : <View testID="composer-send-hold" {...(onQueue && canSend ? sendTouch : {})}>
              <Pressable testID="composer-send" onPress={() => onSend()} accessibilityLabel={working ? "Stop" : sendLabel} disabled={!working && !canSend}
              onLongPress={onQueue && canSend ? holdSend : undefined} delayLongPress={300}
              accessibilityHint={onQueue && canSend ? "Hold and slide up to queue it for after this turn" : undefined}
              accessibilityActions={onQueue && canSend ? [{ name: "queue", label: "Queue after this turn" }] : undefined}
              onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "queue") onQueue?.(); }}
              style={[styles.slot, { backgroundColor: working ? t.c.foreground : canSend ? t.c.accent : t.c.hover },
                // E Ink: nothing to send is an empty ring, not a light gray disc
                t.eink && !working && !canSend && [styles.clear, { borderWidth: 1, borderColor: t.c.lineSoft }]]}>
              {busy ? <Busy color={t.c.idle} /> : <Icon name={working ? "stop-filled" : "arrow-up"} size={working ? 14 : 20} color={working ? t.c.background : canSend ? t.c.onAccent : t.c.idle} />}
            </Pressable></View>}
          </View>}
        </View>
      </View>
    </View>
  );
}

/**
 * The mic beside send: it opens a slot at send's left while sliding out of send's place, so it reads as the mic moving
 * over (and closes back into it). Instant with Remove animations on.
 */
function SlideMic(props: { shown: boolean; children: ReactNode }) {
  return useTheme().eink ? <StillMic {...props} /> : <Sliding {...props} />;
}

/** E Ink: the slot is there or it isn't. */
function StillMic({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <View testID="composer-mic-slot" style={[styles.slide, { width: shown ? COMPOSER.slot : 0, marginLeft: shown ? 0 : -4 }]} pointerEvents={shown ? "auto" : "none"}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}>
      {shown ? children : null}
    </View>
  );
}

function Sliding({ shown, children }: { shown: boolean; children: ReactNode }) {
  const animate = useMotion();
  const open = useSharedValue(shown ? 1 : 0);
  useEffect(() => {
    open.value = animate ? withTiming(shown ? 1 : 0, { duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }) : shown ? 1 : 0;
  }, [shown, animate, open]);
  const style = useAnimatedStyle(() => ({
    width: open.value * COMPOSER.slot,
    // the row's gap only while it's open, so a closed mic leaves no space
    marginLeft: (open.value - 1) * 4,
    opacity: open.value,
    transform: [{ translateX: (1 - open.value) * (COMPOSER.slot + 4) }],
  }));
  return (
    <Animated.View testID="composer-mic-slot" style={[styles.slide, style]} pointerEvents={shown ? "auto" : "none"}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}>
      {children}
    </Animated.View>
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

/** The last levels as bars across all the width there is, newest at the right, moved by the recorder's level (~20 a second) on the UI thread. */
function Wave({ levels, bars, onWidth, still, color, flat }: { levels: SharedValue<number[]>; bars: number; onWidth: (width: number) => void; still: boolean; color: string; flat: string }) {
  return (
    <View testID="composer-wave" onLayout={(e) => onWidth(e.nativeEvent.layout.width)} style={styles.wave}>
      {Array.from({ length: bars }, (_, i) => <Bar key={i} i={i} levels={levels} still={still} color={still ? flat : color} />)}
    </View>
  );
}

function Bar({ i, levels, still, color }: { i: number; levels: SharedValue<number[]>; still: boolean; color: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: still ? 0.1 : withTiming(Math.max(0.1, levels.value[i] ?? 0), { duration: 80 }) }] }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 10, paddingBottom: 10, borderTopWidth: 1 },
  atts: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  att: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: 12, borderWidth: 1 },
  box: { borderRadius: 26, borderWidth: 1, paddingTop: 10, paddingHorizontal: 6, paddingBottom: 6 },
  input: { maxHeight: COMPOSER.line * COMPOSER.maxLines + 12, fontSize: 15, lineHeight: COMPOSER.line, paddingTop: 2, paddingBottom: 8, paddingHorizontal: 12, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 4, height: COMPOSER.slot },
  // one row: as tall as send with one line typed. It still grows with the text, but gives way to the keyboard (the text
  // scrolls), which leaves a phone on its side about one row
  give: { flexShrink: 1 },
  boxOneRow: { flexShrink: 1, paddingTop: 6 },
  body: { flexDirection: "row", flexShrink: 1, minHeight: COMPOSER.slot },
  inputOneRow: { flex: 1, maxHeight: COMPOSER.line * COMPOSER.maxLines + 18, paddingTop: 9, paddingBottom: 9 },
  rowOneRow: { alignSelf: "flex-end", flexShrink: 0 },
  recOneRow: { alignSelf: "flex-end", flex: 1 },
  clear: { backgroundColor: "transparent" },
  // held send's Queue target: a pill just above the composer, its right edge on send's (the gutter, the box's padding)
  queueTarget: { position: "absolute", bottom: "100%", marginBottom: 10, minWidth: 176, flexDirection: "row", alignItems: "center", gap: 8, height: 36,
    paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, elevation: 6 },
  rec: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  wave: { flex: 1, minWidth: 0, height: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between", overflow: "hidden" },
  bar: { width: BAR, height: "100%", borderRadius: 2 },
  slide: { height: COMPOSER.slot, overflow: "hidden", flexShrink: 0 },
  slot: { width: COMPOSER.slot, height: COMPOSER.slot, borderRadius: COMPOSER.slot / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
