import { HarnsKeys } from "harns-keys";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../still";
import { Text } from "@/ui/Text";
import { answer, previewKey, readPrompt } from "@/services/answer";
import { useKeys, useTaking } from "@/services/keys";
import { useTheme } from "../theme";
import type { HcConn as Conn } from "@/services/hc";
import { background } from "@/services/background";

/** How long a question is up before Enter picks: one pressed as it appears was meant for something else. */
export const SEEN_MS = 600;

/**
 * When the agent waits on a question (status blocked), its options read from its screen the way its harness draws them
 * (agent-chat's prompt parser); tapping one presses the keys that choose it, only while the screen still shows the
 * same question. What the screen shows above the question (the command or edit it asks about, and why) comes first, in
 * the terminal's font, so nothing is approved unseen; a long one scrolls.
 * With `keys` (the reply box is empty), a hardware keyboard's arrows move over the options from the one the agent has
 * chosen, and Enter picks, once the question has been up for SEEN_MS.
 */
export function QuestionCard({ conn, terminal, program, message, keys = false }: { conn?: Conn; terminal: string; program: string | null; message?: string; keys?: boolean }) {
  const t = useTheme();
  const [prompt, setPrompt] = useState<any>(null);
  // the question answered from here (by its preview key): the card re-enables when the next question shows
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const answered = answeredKey !== null && prompt != null && previewKey(prompt) === answeredKey;

  useEffect(() => {
    let live = true;
    const tick = () => { if (conn) readPrompt(conn, terminal, program).then((p) => live && setPrompt(p)).catch(() => {}); };
    tick();
    const id = setInterval(tick, 1500);
    return () => { live = false; clearInterval(id); };
  }, [terminal, program, conn]);

  const choose = async (i: number) => {
    if (!conn) return;
    const key = previewKey(prompt);
    const r = await answer(conn, terminal, program, key, () => i);
    if (r === "answered") setAnsweredKey(key);
    else setPrompt(await readPrompt(conn, terminal, program)); // the question changed: show the new one, press nothing
  };

  const options: any[] = prompt?.options ?? [];
  const asked = options.length ? previewKey(prompt) : null;
  const [moved, setMoved] = useState<{ for: string | null; row: number } | null>(null);
  const row = moved?.for === asked && moved ? Math.min(moved.row, options.length - 1) : Math.max(0, options.findIndex((o) => o.selected));
  const since = useRef(0);
  useEffect(() => { since.current = Date.now(); }, [asked]);
  const ready = keys && asked !== null && !answered;
  useTaking("question", ready);
  useKeys((k) => {
    if (k !== "questionUp" && k !== "questionDown" && k !== "questionPick") return false;
    if (!ready) return true;
    if (k !== "questionPick") setMoved({ for: asked, row: (row + (k === "questionUp" ? -1 : 1) + options.length) % options.length });
    else if (Date.now() - since.current >= SEEN_MS) background(choose(row));
    return true;
  }, true);
  const marked = (o: any, i: number) => (ready && HarnsKeys.hasKeyboard() ? i === row : o.selected);

  if (!options.length) {
    return (
      <View style={[styles.card, { borderColor: t.c.blocked, backgroundColor: t.c.surface }]} accessibilityLabel="Needs you">
        <Text style={[styles.q, { color: t.c.blocked }]}>Needs you</Text>
        {message ? <Text style={{ color: t.c.foreground, fontSize: 13 }}>{message}</Text> : null}
      </View>
    );
  }
  const lines: string[] = [].concat(prompt.question ?? []);
  const context = lines.slice(0, -1);
  return (
    <View style={[styles.card, { borderColor: t.c.blocked, backgroundColor: t.c.surface, opacity: answered && !t.eink ? 0.55 : 1 }]} accessibilityLabel="Question">
      {/* E Ink says it's answered, and dashes the options, instead of fading the card */}
      {answered && t.eink ? <Text style={{ color: t.c.dim, fontSize: 12 }}>Answered</Text> : null}
      {context.length > 0 && (
        <ScrollView style={[styles.context, { backgroundColor: t.c.background, borderColor: t.c.border }]} nestedScrollEnabled accessibilityLabel="What it asks about">
          <Text selectable style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 12.5, lineHeight: 18 }}>{context.join("\n")}</Text>
        </ScrollView>
      )}
      <Text style={[styles.q, { color: t.c.blocked }]}>{lines.at(-1) || message || "Needs you"}</Text>
      {options.map((o: any, i: number) => (
        <Pressable key={`${o.n}-${o.label}`} disabled={answered} onPress={() => background(choose(i))} accessibilityRole="button" accessibilityLabel={`option ${o.n} ${o.label}`} accessibilityState={{ selected: Boolean(marked(o, i)) }}
          style={[styles.opt, { borderColor: marked(o, i) ? t.c.accent : t.c.border, backgroundColor: t.c.background }, t.eink && { borderWidth: marked(o, i) ? 3 : 1, borderStyle: answered ? "dashed" : "solid" }]}>
          <Text style={[styles.n, { color: t.c.idle, backgroundColor: t.c.hover }, t.eink && { color: t.c.foreground, backgroundColor: t.c.background, borderWidth: 1, borderColor: t.c.lineSoft, lineHeight: 18 }]}>{o.n}</Text>
          <Text style={{ color: t.c.foreground, fontSize: 14, flex: 1 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginVertical: 8, gap: 6 },
  q: { fontSize: 13, fontWeight: "600" },
  // tall enough for a reason and a command of a few lines without scrolling
  context: { maxHeight: 220, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 10, borderWidth: 1 },
  n: { width: 20, height: 20, borderRadius: 5, textAlign: "center", fontSize: 11, lineHeight: 20, overflow: "hidden" },
});
