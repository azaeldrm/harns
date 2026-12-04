import { rangeColor } from "@harns/core/model/tones.js";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, Path, Rect } from "react-native-svg";
import { useLink } from "@/services/use-link";
import { useSettings } from "@/stores";
import { HARNESSES } from "@/services/send";
import { Icon, type IconName } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { MODE_ICONS, screenValue, sessionLine, type Choice, type Seen } from "./session-line";

type Props = { machine: string; address: string; program: string | null; meta: any; onError?: (message: string) => void };

/** How long harns waits after the last tap on the bolt before typing the effort it landed on. */
export const EFFORT_SETTLE_MS = 1200;

/**
 * The session's buttons inside the composer card, icons only (the desktop's line under the message box): the bolt is
 * the effort (a tap moves to the next level, typed once tapping stops; a long press lists the models and efforts), the
 * mode shows its own icon (a tap presses the harness's key and reads the new one off the screen), and the context as
 * Settings › Context bar reads it: a ring filling as it's used, or a pixel heart draining to what's left. Each says what it moved to in a small pop-up above it.
 */
export function SessionRow({ machine, address, program, meta, onError }: Props) {
  const t = useTheme();
  const conn = useLink(machine);
  const harness = program ? HARNESSES[program] : null;
  const [seen, setSeen] = useState<{ effort?: Seen; mode?: Seen }>({});
  const [menu, setMenu] = useState(false);
  const bar = useSettings((s) => s.contextBar);
  const [tip, setTip] = useState<{ at: "effort" | "mode" | "left"; text: string } | null>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (tipTimer.current) clearTimeout(tipTimer.current); if (settle.current) clearTimeout(settle.current); }, []);
  const line = sessionLine(meta, harness, seen);

  const say = (at: "effort" | "mode" | "left", text: string) => {
    setTip({ at, text });
    if (tipTimer.current) clearTimeout(tipTimer.current);
    tipTimer.current = setTimeout(() => setTip(null), 2000);
  };
  const typeLine = (text: string | null) => {
    if (!text || !conn) return;
    conn.call("terminal.send", { terminal: address, text }).catch((e: Error) => onError?.(e.message || "Couldn't switch"));
  };
  const cycle = async (what: "effort" | "mode", keys: string[], logged: string | null) => {
    if (!conn) return;
    try {
      await conn.call("terminal.keys", { terminal: address, keys });
      const read = line.screen[what];
      if (!read) return;
      for (const [i, wait] of [200, 400, 800].entries()) {
        await new Promise((r) => setTimeout(r, wait));
        const screen = (await conn.call("terminal.read", { terminal: address, lines: 0 }))?.text ?? "";
        const text = screenValue(read, screen, i === 2);
        if (text) { setSeen((s) => ({ ...s, [what]: { logged, text } })); say(what, what === "effort" ? `Effort: ${text}` : text); return; }
      }
    } catch (e) { onError?.((e as Error).message || "Couldn't switch"); }
  };
  /** The next effort, shown at once; typed into the agent once the taps stop. */
  const nextEffort = () => {
    const e = line.effort;
    if (!e) { if (line.model?.choices.length) setMenu(true); return; }
    if (e.cycle) { void cycle("effort", e.cycle, meta?.effort ?? null); return; }
    if (!e.next) { if (line.model?.choices.length) setMenu(true); return; }
    const next = e.next;
    setSeen((s) => ({ ...s, effort: { logged: meta?.effort ?? null, text: next.key } }));
    say("effort", `Effort: ${next.text}`);
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => typeLine(next.line), EFFORT_SETTLE_MS);
  };
  const pick = (c: Choice, what: "model" | "effort") => {
    setMenu(false);
    if (c.on) return;
    if (what === "effort") setSeen((s) => ({ ...s, effort: { logged: meta?.effort ?? null, text: c.key } }));
    typeLine(c.line);
  };

  const modeIcon = (line.mode && MODE_ICONS[line.mode.key]) as IconName | undefined;
  const bypass = line.mode?.key === "bypassPermissions";
  return (
    <View style={styles.row} testID="session-row">
      {(line.effort || line.model?.choices.length) ? (
        <IconButton label={line.effort ? `Effort ${line.effort.text}` : "Model and effort"} onPress={nextEffort} onLongPress={() => setMenu(true)}
          tip={tip?.at === "effort" ? tip.text : null}>
          <Bolt level={line.effort?.level ?? 0} color={line.effort && line.effort.level >= 1 ? t.c.foreground : t.c.idle} />
        </IconButton>
      ) : null}
      {line.mode ? (
        <IconButton label={`Mode ${line.mode.full}`} disabled={!line.mode.cycle} onPress={() => void cycle("mode", line.mode!.cycle!, line.mode!.logged)}
          onLongPress={() => say("mode", line.mode!.full)} tip={tip?.at === "mode" ? tip.text : null}>
          <Icon name={modeIcon ?? "shield"} size={20} color={bypass ? t.c.blocked : t.c.idle} />
        </IconButton>
      ) : null}
      {line.left && bar === "health" ? (
        <IconButton label={`${line.left} of context left`} onPress={() => say("left", line.share != null ? `${line.left} of context left` : `${line.left} tokens of context used`)}
          tip={tip?.at === "left" ? tip.text : null}>
          <Heart left={line.share ?? 100} color={line.share != null ? rangeColor(t.c, 1 - line.share / 100) : t.c.idle} dim={t.c.border} />
        </IconButton>
      ) : line.left ? (() => {
        const used = line.share != null ? Math.round(100 - line.share) : null;
        const words = used != null ? `${used}% of context used` : `${line.left} tokens of context used`;
        return (
          <IconButton label={words} onPress={() => say("left", words)} tip={tip?.at === "left" ? tip.text : null}>
            <ContextRing used={used ?? 0} color={used != null ? rangeColor(t.c, used / 100) : t.c.idle} track={t.c.border} />
          </IconButton>
        );
      })() : null}
      {menu && (
        <Modal transparent animationType="slide" onRequestClose={() => setMenu(false)} statusBarTranslucent>
          <Pressable style={styles.scrim} onPress={() => setMenu(false)} accessibilityLabel="Close" />
          <View style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }]} accessibilityLabel="Model and effort">
            <ScrollView style={{ maxHeight: 460 }}>
              {line.model?.choices.length ? <Section title={`Model · ${harness?.label ?? "agent"}`} choices={line.model.choices} onPick={(c) => pick(c, "model")} /> : null}
              {line.effort?.choices.length ? <Section title="Effort" choices={line.effort.choices} onPick={(c) => pick(c, "effort")} /> : null}
            </ScrollView>
            <Text style={[styles.note, { color: t.c.dim }]}>Sends /model or /effort to the agent, as you would</Text>
          </View>
        </Modal>
      )}
    </View>
  );
}

function Section({ title, choices, onPick }: { title: string; choices: Choice[]; onPick: (c: Choice) => void }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={[styles.h, { color: t.c.idle }]}>{title}</Text>
      {choices.map((c) => (
        <Pressable key={c.key} onPress={() => onPick(c)} accessibilityRole="button" accessibilityLabel={c.text}
          style={({ pressed }) => [styles.item, (pressed || c.on) && { backgroundColor: t.c.selected }]}>
          <View style={{ width: 20 }}>{c.on ? <Icon name="check" size={16} color={t.c.foreground} /> : null}</View>
          <Text style={{ color: t.c.foreground, fontSize: 15, flex: 1 }}>{c.text}</Text>
          {c.on ? <Text style={{ color: t.c.idle, fontSize: 12 }}>current</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** A 40 px round icon button with a small pop-up above it while `tip` is set. */
function IconButton({ label, onPress, onLongPress, disabled, tip, children }: { label: string; onPress: () => void; onLongPress?: () => void; disabled?: boolean; tip: string | null; children: React.ReactNode }) {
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
      <Pressable onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => [styles.btn, pressed && { backgroundColor: t.c.hover }]}>
        {children}
      </Pressable>
    </View>
  );
}

const ZAP = "M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z";
/** The effort as a bolt filled from the bottom to `level` (0 outline, 1 solid). */
export function Bolt({ level, color, size = 20 }: { level: number; color: string; size?: number }) {
  const h = 20 * Math.min(1, Math.max(0, level));
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" testID="effort-bolt">
      <Defs><ClipPath id="bolt-fill"><Rect x="0" y={22 - h} width="24" height={h} /></ClipPath></Defs>
      <Path d={ZAP} fill={color} clipPath="url(#bolt-fill)" />
      <Path d={ZAP} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

/** The context used as a ring filling clockwise from 12 o'clock, over a dim track. */
export function ContextRing({ used, color, track, size = 22 }: { used: number; color: string; track: string; size?: number }) {
  const r = 8, c = 2 * Math.PI * r, share = Math.min(100, Math.max(0, used)) / 100;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" testID="context-ring">
      <Circle cx={12} cy={12} r={r} fill="none" stroke={track} strokeWidth={2.5} />
      {share > 0 ? <Circle cx={12} cy={12} r={r} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round"
        strokeDasharray={`${(c * share).toFixed(2)} ${c.toFixed(2)}`} transform="rotate(-90 12 12)" /> : null}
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
  item: { flexDirection: "row", alignItems: "center", gap: 10, height: 48, paddingHorizontal: 20 },
  note: { fontSize: 12, marginHorizontal: 20, marginTop: 6 },
});
