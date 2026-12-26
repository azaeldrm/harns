import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Text } from "@/ui/Text";
import { HarnsTerminalView, type HarnsTerminalHandle } from "harns-terminal";
import { AttachSession } from "@/services/attach";
import { useLink } from "@/services/use-link";
import { useSettings, useTerminals } from "@/stores";
import { TERMINAL_FONT_SIZE } from "@/stores/settings";
import { MONO_FONTS, useTheme } from "../theme";
import { ScrollView } from "../still";
import { openKeyBarEditor } from "../screens/KeyBarSheet";
import { HOLD_MS } from "../tree/agent-drag";
import { STICKY, barKey, cleanKeyBar, keyLabel, withModifiers, type BarKey, type Modifiers } from "./keybar";
import { base64ToText } from "@/services/base64";
import { background } from "@/services/background";

/**
 * The agent's live terminal: Termux's native view on hc's attach stream, with the key bar a phone keyboard lacks. Under
 * E Ink it draws black on white, and output reaches it once a second except just after typing.
 */
export function TerminalPane({ machine, address }: { machine: string; address: string }) {
  const t = useTheme();
  const terminalFont = useSettings((st) => st.terminalFont);
  const fontSize = useSettings((st) => st.terminalFontSize);
  const rawKeys = useSettings((st) => st.terminalKeys);
  const keys = cleanKeyBar(rawKeys);
  const view = useRef<HarnsTerminalHandle>(null);
  const session = useRef<AttachSession | null>(null);
  // the view's last measured size: a reconnect attaches with it (the view doesn't measure again when nothing changed)
  const size = useRef<{ cols: number; rows: number } | null>(null);
  // attach once the view has measured: the paint then fits it, and the view's emulator, made at its first measure, keeps it
  const [measured, setMeasured] = useState(false);
  const [mods, setMods] = useState<Modifiers>({ ctrl: false, alt: false });
  const modsRef = useRef(mods);
  modsRef.current = mods;
  const restarts = useTerminals((s) => s.byMachine[machine]?.terminals?.[address]?.restarts ?? 0);

  const conn = useLink(machine);
  const batching = useRef(t.eink);
  batching.current = t.eink;
  // the restarts this pane's attach already covers: one from before it opened isn't a reason to attach again
  const attachedAt = useRef(restarts);
  const restartsNow = useRef(restarts);
  restartsNow.current = restarts;
  useEffect(() => {
    if (!conn || !measured) return; // attach once the link is up (and again after it comes back) and the view has its size
    attachedAt.current = restartsNow.current;
    const s = new AttachSession(() => conn, address, { feed: (b64) => background(view.current?.feed(b64)) }, undefined, size.current);
    session.current = s;
    s.setBatching(batching.current);
    background(s.open());
    return () => { background(s.close()); session.current = null; };
  }, [machine, address, conn, measured]);

  useEffect(() => { session.current?.setBatching(t.eink); }, [t.eink]);

  useEffect(() => {
    if (restarts === attachedAt.current) return;
    attachedAt.current = restarts;
    background(session.current?.restarted());
  }, [restarts]);

  // back in front: another viewer (the desktop) may have sized the terminal for itself meanwhile
  useFocusEffect(useCallback(() => {
    const sub = AppState.addEventListener("change", (state) => { if (state === "active") session.current?.reclaim(); });
    return () => sub.remove();
  }, []));

  const release = () => setMods({ ctrl: false, alt: false });
  const onKey = (k: BarKey) => {
    if (STICKY.has(k)) { setMods((m) => ({ ...m, [k]: !m[k as "ctrl" | "alt"] })); return; }
    const bytes = barKey(k, modsRef.current);
    if (bytes) session.current?.input(bytes);
    release();
  };
  /** Keyboard/IME input from the native view; a sticky ctrl/alt applies to the next character typed. */
  const onInput = (b64: string) => {
    const m = modsRef.current;
    if (m.ctrl || m.alt) {
      const text = base64ToText(b64);
      session.current?.input(withModifiers(text, m));
      release();
    } else session.current?.inputBase64(b64);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.c.canvas }}>
      <HarnsTerminalView
        ref={view}
        style={{ flex: 1 }}
        theme={{ foreground: t.c.foreground, background: t.c.canvas, cursor: t.cursor, ansi: t.ansi }}
        monochrome={t.eink}
        fontSize={fontSize}
        minFontSize={TERMINAL_FONT_SIZE.min}
        maxFontSize={TERMINAL_FONT_SIZE.max}
        onFontSize={(e) => useSettings.getState().update({ terminalFontSize: e.nativeEvent.size })}
        fontFamily={MONO_FONTS[terminalFont]}
        onInput={(e) => onInput(e.nativeEvent.data)}
        onResize={(e) => { size.current = { cols: e.nativeEvent.cols, rows: e.nativeEvent.rows }; session.current?.resize(e.nativeEvent.cols, e.nativeEvent.rows); setMeasured(true); }}
        accessibilityLabel="Terminal"
      />
      {/* one line of keys at their own width, scrolling sideways for the rest (the design: about six in view); long-press opens the editor */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
        style={[styles.barScroll, { backgroundColor: t.c.surface, borderTopColor: t.c.border }]} contentContainerStyle={styles.barFill} accessibilityLabel="Key bar">
        <Pressable testID="key-bar-area" onLongPress={openKeyBarEditor} delayLongPress={HOLD_MS} accessible={false} style={styles.bar}>
          {keys.map((k) => {
            const on = (k === "ctrl" && mods.ctrl) || (k === "alt" && mods.alt);
            return (
              <Pressable key={k} onPress={() => onKey(k)} onLongPress={openKeyBarEditor} delayLongPress={HOLD_MS}
                accessibilityRole="button" accessibilityLabel={`key ${k}`} accessibilityHint="Hold to edit the key bar"
                style={[styles.key, { backgroundColor: on ? (t.eink ? t.c.foreground : t.c.selected) : t.c.raised, borderColor: on ? t.c.accent : t.c.border }]}>
                <Text numberOfLines={1} style={{ color: on ? (t.eink ? t.c.background : t.c.accent) : t.c.foreground, fontFamily: t.font.mono, fontSize: 12 }}>{keyLabel(k)}</Text>
              </Pressable>
            );
          })}
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  barScroll: { flexGrow: 0, borderTopWidth: 1 },
  barFill: { flexGrow: 1 },
  bar: { flexDirection: "row", gap: 6, paddingHorizontal: 8, paddingVertical: 8, flexGrow: 1 },
  key: { minWidth: 52, height: 36, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
