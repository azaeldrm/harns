import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useLink } from "@/services/use-link";
import { HARNESSES } from "@/services/send";
import { Icon } from "@/ui/Icon";
import { ProgramLogo, type Program } from "@/ui/ProgramLogo";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { screenValue, sessionLine, type Choice, type Seen } from "./session-line";

type Props = { machine: string; address: string; program: string | null; meta: any; onError?: (message: string) => void };

/**
 * The model, effort and mode under the composer, with the context left (the desktop's line under the message box): a
 * list switches by typing the harness's command (/model, /effort); a tap on a cycling one presses its keys and reads
 * the new value off the screen.
 */
export function SessionRow({ machine, address, program, meta, onError }: Props) {
  const t = useTheme();
  const conn = useLink(machine);
  const harness = program ? HARNESSES[program] : null;
  const [seen, setSeen] = useState<{ effort?: Seen; mode?: Seen }>({});
  const [menu, setMenu] = useState<null | { title: string; note: string; choices: Choice[] }>(null);
  const line = sessionLine(meta, harness, seen);

  const typeLine = (text: string | null) => {
    setMenu(null);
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
        if (text) { setSeen((s) => ({ ...s, [what]: { logged, text } })); return; }
      }
    } catch (e) { onError?.((e as Error).message || "Couldn't switch"); }
  };

  if (!line.model && !line.effort && !line.mode && !line.left) return <View style={styles.row} />;
  return (
    <View style={styles.row} testID="session-row">
      {line.model && (
        <Pick label={`Model ${line.model.text}`} disabled={!line.model.choices.length}
          onPress={() => setMenu({ title: `Model · ${harness?.label ?? "agent"}`, note: "Sends /model to the agent, as you would", choices: line.model!.choices })}>
          {program ? <ProgramLogo program={program as Program} size={13} color={t.c.idle} /> : null}
          <Text numberOfLines={1} style={[styles.txt, { color: t.c.foreground, fontWeight: "500" }]}>{line.model.text}</Text>
          {line.model.choices.length ? <Icon name="chevron-down" size={12} /> : null}
        </Pick>
      )}
      {line.effort && (
        <Pick label={`Effort ${line.effort.text}`} keep disabled={!line.effort.cycle && !line.effort.choices.length}
          onPress={() => (line.effort!.cycle ? void cycle("effort", line.effort!.cycle, meta?.effort ?? null)
            : setMenu({ title: "Effort", note: "Sends the effort to the agent", choices: line.effort!.choices }))}>
          <Icon name="zap" size={13} />
          <Text numberOfLines={1} style={[styles.txt, { color: t.c.idle }]}>{line.effort.text}</Text>
        </Pick>
      )}
      {line.mode && (
        <Pick label={`Mode ${line.mode.text}`} shrink disabled={!line.mode.cycle} onPress={() => void cycle("mode", line.mode!.cycle!, line.mode!.logged)}>
          <Icon name="shield" size={13} />
          <Text numberOfLines={1} style={[styles.txt, { color: t.c.idle }]}>{line.mode.text}</Text>
        </Pick>
      )}
      <View style={styles.sp} />
      {line.left && (
        <View style={styles.left} accessibilityLabel={`${line.left} of context left`}>
          <Icon name="heart-pixel" size={13} />
          <Text style={[styles.txt, { color: t.c.idle }]}>{line.left}</Text>
        </View>
      )}
      {menu && (
        <Modal transparent animationType="slide" onRequestClose={() => setMenu(null)} statusBarTranslucent>
          <Pressable style={styles.scrim} onPress={() => setMenu(null)} accessibilityLabel="Close" />
          <View style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }]} accessibilityLabel={menu.title}>
            <Text style={[styles.h, { color: t.c.idle }]}>{menu.title}</Text>
            <ScrollView style={{ maxHeight: 380 }}>
              {menu.choices.map((c) => (
                <Pressable key={c.key} onPress={() => (c.on ? setMenu(null) : typeLine(c.line))} accessibilityRole="button" accessibilityLabel={c.text}
                  style={({ pressed }) => [styles.item, (pressed || c.on) && { backgroundColor: t.c.selected }]}>
                  <View style={{ width: 20 }}>{c.on ? <Icon name="check" size={16} color={t.c.foreground} /> : null}</View>
                  <Text style={{ color: t.c.foreground, fontSize: 15, flex: 1 }}>{c.text}</Text>
                  {c.on ? <Text style={{ color: t.c.idle, fontSize: 12 }}>current</Text> : null}
                </Pressable>
              ))}
            </ScrollView>
            <Text style={[styles.note, { color: t.c.dim }]}>{menu.note}</Text>
          </View>
        </Modal>
      )}
    </View>
  );
}

/** One item on the row: a 28 px pill; `keep` never shortens (the effort), `shrink` shortens first (the mode). */
function Pick({ label, onPress, disabled, keep, shrink, children }: { label: string; onPress: () => void; disabled?: boolean; keep?: boolean; shrink?: boolean; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [styles.pick, { flexShrink: keep ? 0 : shrink ? 4 : 1 }, pressed && { backgroundColor: t.c.hover }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, minWidth: 0 },
  pick: { flexDirection: "row", alignItems: "center", gap: 4, height: 28, paddingHorizontal: 6, borderRadius: 14, minWidth: 0 },
  txt: { fontSize: 12.5, flexShrink: 1 },
  sp: { flex: 1, minWidth: 2 },
  left: { flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 4, flexShrink: 0 },
  scrim: { flex: 1, backgroundColor: "#0008" },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderBottomWidth: 0, paddingTop: 16, paddingBottom: 24 },
  h: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, height: 50, paddingHorizontal: 20 },
  note: { fontSize: 12, marginHorizontal: 20, marginTop: 10 },
});
