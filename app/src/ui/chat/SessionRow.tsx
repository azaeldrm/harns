import { rangeColor } from "@harns/core/model/tones.js";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { useLink } from "@/services/use-link";
import { useSettings } from "@/stores";
import { HARNESSES } from "@/services/send";
import { Icon, type IconName } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { MODE_ICONS, screenValue, sessionLine, type Choice, type Seen } from "./session-line";
import { background } from "@/services/background";

type Props = { machine: string; address: string; program: string | null; meta: any; onError?: (message: string) => void };

/** Modes a harness lists but never reaches by its cycle key in practice, left out of the menu. */
const HIDDEN_MODES = new Set(["dontAsk"]);
/** The share used past which the context pie takes the theme's warning colours (grey below it, like every button). */
const PIE_CALM = 75;

/**
 * The session's buttons inside the composer card, icons only and all grey (design deck, Model and effort): a bot head is
 * the model (one tap lists the models; read-only for a harness that can't switch them), sliders hold the effort (a bar
 * with a stop per level the harness offers) and the mode in one menu (red while permissions are bypassed), and the
 * context as Settings › Context bar reads it: a pie filling as it's used, or a pixel heart draining to what's left. Each
 * says what it moved to in a small pop-up above it.
 */
export function SessionRow({ machine, address, program, meta, onError }: Props) {
  const t = useTheme();
  const conn = useLink(machine);
  const harness = program ? HARNESSES[program] : null;
  const [seen, setSeen] = useState<{ effort?: Seen; mode?: Seen }>({});
  const [menu, setMenu] = useState<"model" | "tune" | null>(null);
  const bar = useSettings((s) => s.contextBar);
  const [tip, setTip] = useState<{ at: "model" | "tune" | "left"; text: string } | null>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (tipTimer.current) clearTimeout(tipTimer.current); }, []);
  const line = sessionLine(meta, harness, seen);

  const say = (at: "model" | "tune" | "left", text: string) => {
    setTip({ at, text });
    if (tipTimer.current) clearTimeout(tipTimer.current);
    tipTimer.current = setTimeout(() => setTip(null), 2000);
  };
  const typeLine = (text: string | null) => {
    if (!text || !conn) return;
    conn.call("terminal.send", { terminal: address, text }).catch((e: Error) => onError?.(e.message || "Couldn't switch"));
  };
  // the change under way: a newer pick, or leaving the chat, stops an older one between key presses
  const run = useRef(0);
  const busy = useRef(false);
  // resolves once the screen shows the last key pressed: a newer pick waits for it, or it would start from an old screen
  const settled = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => { run.current++; }, []);
  /** What the screen shows for the effort or mode now, without waiting; null if it doesn't show. */
  const readNow = async (what: "effort" | "mode"): Promise<string | null> => {
    const read = line.screen[what];
    if (!read || !conn) return null;
    return screenValue(read, (await conn.call("terminal.read", { terminal: address, lines: 0 }))?.text ?? "", true) || null;
  };
  /**
   * What the screen shows once it has moved on from `before` after a key, retried while the harness redraws; `before`
   * again if it never moves, null if it never shows.
   */
  const readBack = async (what: "effort" | "mode", before: string | null): Promise<string | null> => {
    const read = line.screen[what];
    if (!read || !conn) return null;
    let last: string | null = null;
    for (const [i, wait] of [150, 300, 600, 1200].entries()) {
      await new Promise((r) => setTimeout(r, wait));
      const screen = (await conn.call("terminal.read", { terminal: address, lines: 0 }))?.text ?? "";
      last = screenValue(read, screen, i === 3) || last;
      if (last && last.toLowerCase() !== before?.toLowerCase()) return last;
    }
    return last;
  };
  /**
   * Presses the harness's key for the next effort or mode until the screen shows `target`. It stops when the screen
   * comes back to where it started (the target isn't in this session's cycle, e.g. bypass without its flag, so the
   * agent is left as it was), when the key doesn't move it, or after `count` presses.
   */
  const reach = async (what: "effort" | "mode", keys: string[], target: string, count: number, logged: string | null, from: string | null) => {
    if (!conn) return;
    const mine = ++run.current;
    busy.current = true;
    const is = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
    try {
      await settled.current;
      if (run.current !== mine) return;
      const start = (await readNow(what)) ?? from;
      if (is(start, target)) { if (start) setSeen((s) => ({ ...s, [what]: { logged, text: start } })); return; }
      let at = start;
      for (let i = 0; i < count; i++) {
        if (run.current !== mine) return;
        const before = at;
        const moved = conn.call("terminal.keys", { terminal: address, keys }).then(() => readBack(what, before));
        settled.current = moved.catch(() => {});
        const text = await moved;
        if (run.current !== mine) return;
        if (!text || is(text, at)) break;
        at = text;
        setSeen((s) => ({ ...s, [what]: { logged, text } }));
        if (is(text, target)) { say("tune", what === "effort" ? `Effort: ${text}` : text); return; }
        if (is(text, start)) { onError?.(`${target} isn't available in this session`); return; }
      }
      onError?.(`Couldn't reach ${target}`);
    } catch (e) { if (run.current === mine) onError?.((e as Error).message || "Couldn't switch"); }
    finally { if (run.current === mine) busy.current = false; }
  };

  const pickModel = (c: Choice) => {
    setMenu(null);
    if (c.on) return;
    say("model", `Model: ${c.text}`);
    typeLine(c.line);
  };
  const efforts: string[] = harness?.efforts ?? [];
  const pickEffort = (e: string) => {
    setMenu(null);
    const eff = line.effort;
    if (!eff || e === eff.text) return;
    const c = eff.choices.find((x) => x.key === e);
    if (c) {
      setSeen((s) => ({ ...s, effort: { logged: meta?.effort ?? null, text: c.key } }));
      say("tune", `Effort: ${c.text}`);
      typeLine(c.line);
    } else if (eff.cycle) background(reach("effort", eff.cycle, e, efforts.length, meta?.effort ?? null, eff.text));
  };
  const modes = Object.entries(harness?.modes ?? {}).filter(([k]) => !HIDDEN_MODES.has(k)) as [string, string][];
  const pickMode = (key: string, name: string) => {
    setMenu(null);
    const m = line.mode;
    if (!m?.cycle) return;
    if (key === m.key && !busy.current) return; // during a change, a press on its way may be about to leave this mode
    background(reach("mode", m.cycle, name, modes.length + 1, m.logged, m.full));
  };

  const bypass = line.mode?.key === "bypassPermissions";
  const effortLevels = line.effort ? (line.effort.choices.length ? line.effort.choices.map((c) => c.key) : line.effort.cycle ? efforts : []) : [];
  const canTune = effortLevels.length > 0 || !!line.mode;
  const used = line.share != null ? Math.round(100 - line.share) : null;
  const words = used != null ? `${used}% of context used` : line.left ? `${line.left} tokens of context used` : "";
  const ofModel = line.model ? ` · ${line.model.text}` : "";
  return (
    <View style={styles.row} testID="session-row">
      {line.model ? (
        <IconButton label={`Model ${line.model.text}`} onPress={() => setMenu("model")} tip={tip?.at === "model" ? tip.text : null}>
          <Icon name="bot" size={20} color={t.c.idle} />
        </IconButton>
      ) : null}
      {canTune ? (
        <IconButton label={[line.effort && `Effort ${line.effort.text}`, line.mode && `Mode ${line.mode.full}`].filter(Boolean).join(", ")}
          onPress={() => setMenu("tune")} tip={tip?.at === "tune" ? tip.text : null}>
          <Icon name="sliders" size={20} color={bypass ? t.c.blocked : t.c.idle} />
        </IconButton>
      ) : null}
      {line.left && bar === "health" ? (
        <IconButton label={`${line.left} of context left`} onPress={() => say("left", (line.share != null ? `${line.left} of context left` : `${line.left} tokens of context used`) + ofModel)}
          tip={tip?.at === "left" ? tip.text : null}>
          <Heart left={line.share ?? 100} color={line.share != null ? rangeColor(t.c, 1 - line.share / 100) : t.c.idle} dim={t.c.border} />
        </IconButton>
      ) : line.left ? (
        <IconButton label={words} onPress={() => say("left", words + ofModel)} tip={tip?.at === "left" ? tip.text : null}>
          <ContextPie used={used ?? 0} color={used != null && used >= PIE_CALM ? rangeColor(t.c, used / 100) : t.c.idle} track={t.c.border} />
        </IconButton>
      ) : null}
      {menu && (
        <Modal transparent animationType="slide" onRequestClose={() => setMenu(null)} statusBarTranslucent>
          <Pressable style={styles.scrim} onPress={() => setMenu(null)} accessibilityLabel="Close" />
          {menu === "model" && line.model ? (
            <View style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }]} accessibilityLabel="Model">
              <ScrollView style={{ maxHeight: 460 }}>
                {line.model.choices.length
                  ? <Section title={`Model · ${harness?.label ?? "agent"}`} choices={line.model.choices} onPick={pickModel} />
                  : <Section title={`Model · ${harness?.label ?? "agent"}`} choices={[{ key: "now", text: line.model.text, on: true, line: null }]} onPick={() => setMenu(null)} current="running" />}
              </ScrollView>
              <Text style={[styles.note, { color: t.c.dim }]}>
                {line.model.choices.length ? "Sends /model to the agent, as you would" : `harns can't switch ${harness?.label ?? "this agent"}'s model. Change it in the terminal; this follows.`}
              </Text>
            </View>
          ) : null}
          {menu === "tune" ? (
            <View style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }]} accessibilityLabel="Effort and mode">
              <ScrollView style={{ maxHeight: 520 }}>
                {effortLevels.length ? (
                  <EffortSlider title={`Effort · ${harness?.label ?? "agent"}`} levels={effortLevels} current={line.effort?.text ?? null} onPick={pickEffort} />
                ) : null}
                {line.mode ? (
                  <View>
                    <Text style={[styles.h, { color: t.c.idle }]}>Mode</Text>
                    {(line.mode.cycle ? modes : [[line.mode.key, line.mode.full] as [string, string]]).map(([key, name]) => {
                      const on = key === line.mode!.key;
                      const danger = key === "bypassPermissions";
                      return (
                        <Pressable key={key} onPress={() => pickMode(key, name)} accessibilityRole="button" accessibilityLabel={`Mode ${name}`} accessibilityState={{ selected: on }}
                          style={({ pressed }) => [styles.item, (pressed || on) && { backgroundColor: t.c.selected }]}>
                          <Icon name={(MODE_ICONS[key] ?? "shield") as IconName} size={18} color={danger ? t.c.blocked : t.c.idle} />
                          <Text style={{ color: danger ? t.c.blocked : t.c.foreground, fontSize: 15, flex: 1 }}>{name}</Text>
                          {on ? <Icon name="check" size={16} color={t.c.foreground} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </ScrollView>
              <Text style={[styles.note, { color: t.c.dim }]}>Sends /effort, or moves the mode, as you would</Text>
            </View>
          ) : null}
        </Modal>
      )}
    </View>
  );
}

/**
 * The effort as a bar (design deck, Model and effort): a stop per level the harness offers and a knob. Dragging snaps it
 * from stop to stop with a tick, the header naming the level under the finger (the thumb covers the knob); letting go,
 * or a tap on a stop, picks it. Screen readers adjust it a level at a time.
 */
function EffortSlider({ title, levels, current, onPick }: { title: string; levels: string[]; current: string | null; onPick: (level: string) => void }) {
  const t = useTheme();
  const at = Math.max(0, levels.indexOf(current ?? ""));
  const [held, setHeld] = useState<number | null>(null);
  const shown = held ?? at;
  const track = useRef<ComponentRef<typeof View>>(null);
  const box = useRef({ x: 0, w: 1 });
  const heldRef = useRef<number | null>(null);
  const stopAt = (pageX: number) => Math.min(levels.length - 1, Math.max(0, Math.round(((pageX - box.current.x) / box.current.w) * (levels.length - 1))));
  const hold = (i: number) => {
    if (heldRef.current !== i) { if (heldRef.current != null) void Haptics.selectionAsync().catch(() => {}); heldRef.current = i; setHeld(i); }
  };
  const measure = (then?: () => void) => track.current?.measureInWindow((left, _top, width) => { if (width > 0) box.current = { x: left, w: width }; then?.(); });
  // the View's own touch responder: the bar takes the touch and keeps it while the finger moves (never the sheet's scroll)
  const touch = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { const x = e.nativeEvent.pageX; hold(stopAt(x)); measure(() => hold(stopAt(x))); },
    onResponderMove: (e: GestureResponderEvent) => hold(stopAt(e.nativeEvent.pageX)),
    onResponderRelease: () => { const i = heldRef.current; heldRef.current = null; setHeld(null); if (i != null) onPick(levels[i]); },
    onResponderTerminate: () => { heldRef.current = null; setHeld(null); },
  };
  const p = levels.length > 1 ? shown / (levels.length - 1) : 0;
  return (
    <View style={{ marginBottom: 10 }}>
      <View style={styles.effH}>
        <Text style={{ color: t.c.idle, fontSize: 12 }}>{title}</Text>
        <Text testID="effort-value" style={{ color: held != null ? t.c.accent : t.c.foreground, fontSize: 13, fontWeight: "500" }}>{levels[shown]}</Text>
      </View>
      <View ref={track} testID="effort-slider" {...touch} style={styles.track} onLayout={() => measure()}
        accessibilityRole="adjustable" accessibilityLabel="Effort" accessibilityValue={{ text: levels[shown] }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          const i = Math.min(levels.length - 1, Math.max(0, at + (e.nativeEvent.actionName === "increment" ? 1 : -1)));
          if (i !== at) onPick(levels[i]);
        }}>
        <View pointerEvents="none" style={[styles.rail, { backgroundColor: t.c.border }]} />
        <View pointerEvents="none" style={[styles.rail, { backgroundColor: t.c.idle, right: undefined, width: `${p * 100}%` }]} />
        {levels.map((l, i) => (
          <View key={l} pointerEvents="none" style={[styles.stop, { left: `${(levels.length > 1 ? i / (levels.length - 1) : 0) * 100}%`, backgroundColor: t.c.dim }]} />
        ))}
        <View pointerEvents="none" style={[styles.knob, { left: `${p * 100}%`, backgroundColor: t.c.foreground, transform: [{ scale: held != null ? 1.18 : 1 }] }]} />
      </View>
    </View>
  );
}

function Section({ title, choices, onPick, current = "current" }: { title: string; choices: Choice[]; onPick: (c: Choice) => void; current?: string }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={[styles.h, { color: t.c.idle }]}>{title}</Text>
      {choices.map((c) => (
        <Pressable key={c.key} onPress={() => onPick(c)} accessibilityRole="button" accessibilityLabel={c.text}
          style={({ pressed }) => [styles.item, (pressed || c.on) && { backgroundColor: t.c.selected }]}>
          <View style={{ width: 20 }}>{c.on ? <Icon name="check" size={16} color={t.c.foreground} /> : null}</View>
          <Text style={{ color: t.c.foreground, fontSize: 15, flex: 1 }}>{c.text}</Text>
          {c.on ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{current}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** A 40 px round icon button with a small pop-up above it while `tip` is set. */
function IconButton({ label, onPress, tip, children }: { label: string; onPress: () => void; tip: string | null; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View>
      {tip ? (
        // centred over the button in a wide, see-through holder, so the text never wraps to the button's 40 px
        <View pointerEvents="none" style={styles.tipHolder} accessibilityLiveRegion="polite">
          <View style={[styles.tip, { backgroundColor: t.c.raised, borderColor: t.c.border }]}>
            <Text numberOfLines={1} style={{ color: t.c.foreground, fontSize: 12, fontWeight: "500" }}>{tip}</Text>
          </View>
        </View>
      ) : null}
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => [styles.btn, pressed && { backgroundColor: t.c.hover }]}>
        {children}
      </Pressable>
    </View>
  );
}

/** The context used as a wedge filling clockwise from 12 o'clock inside a thin outline (design deck, Context window). */
export function ContextPie({ used, color, track, size = 22 }: { used: number; color: string; track: string; size?: number }) {
  const share = Math.min(100, Math.max(0, used)) / 100;
  const a = Math.min(share, 0.999) * 2 * Math.PI, r = 8;
  const x = (12 + r * Math.sin(a)).toFixed(2), y = (12 - r * Math.cos(a)).toFixed(2);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" testID="context-pie">
      <Circle cx={12} cy={12} r={9.5} fill="none" stroke={track} strokeWidth={1.5} />
      {share > 0 ? <Path d={`M12 12V4A8 8 0 ${a > Math.PI ? 1 : 0} 1 ${x} ${y}Z`} fill={color} /> : null}
    </Svg>
  );
}

const HEART = ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"];
/** The context left as a pixel heart draining from the top: rows still left in the bar's colour, used rows dim. */
export function Heart({ left, color, dim }: { left: number; color: string; dim: string }) {
  const full = Math.round((6 * Math.min(100, Math.max(0, left))) / 100);
  return (
    <Svg width={21} height={18} viewBox="0 0 7 6" testID="context-heart">
      {HEART.flatMap((row, y) => [...row].map((c, x) => (c === "1"
        ? <Rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={y >= 6 - full ? color : dim} />
        : null)))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tipHolder: { position: "absolute", bottom: 46, left: -120, right: -120, alignItems: "center", zIndex: 10 },
  tip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 9, borderWidth: 1 },
  scrim: { flex: 1, backgroundColor: "#0008" },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderBottomWidth: 0, paddingTop: 16, paddingBottom: 24 },
  h: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, height: 48, paddingHorizontal: 20 },
  effH: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginHorizontal: 20, marginBottom: 2 },
  track: { height: 40, marginHorizontal: 32, justifyContent: "center" },
  rail: { position: "absolute", left: 0, right: 0, height: 4, borderRadius: 2 },
  stop: { position: "absolute", width: 6, height: 6, marginLeft: -3, borderRadius: 3 },
  knob: { position: "absolute", width: 24, height: 24, marginLeft: -12, borderRadius: 12, elevation: 3 },
  note: { fontSize: 12, marginHorizontal: 20, marginTop: 6 },
});
