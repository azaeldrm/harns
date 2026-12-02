import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { answer, previewKey, readPrompt } from "@/services/answer";
import { useTheme } from "../theme";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/**
 * When the agent waits on a question (status blocked), its options read from its screen the way its harness draws them
 * (agent-chat's prompt parser); tapping one presses the keys that choose it, only while the screen still shows the
 * same question.
 */
export function QuestionCard({ conn, terminal, program, message }: { conn?: Conn; terminal: string; program: string | null; message?: string }) {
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
  }, [terminal, program, conn]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (i: number) => {
    if (!conn) return;
    const key = previewKey(prompt);
    const r = await answer(conn, terminal, program, key, () => i);
    if (r === "answered") setAnsweredKey(key);
    else setPrompt(await readPrompt(conn, terminal, program)); // the question changed: show the new one, press nothing
  };

  if (!prompt?.options?.length) {
    return (
      <View style={[styles.card, { borderColor: t.c.blocked, backgroundColor: t.c.surface }]} accessibilityLabel="Needs you">
        <Text style={[styles.q, { color: t.c.blocked }]}>Needs you</Text>
        {message ? <Text style={{ color: t.c.foreground, fontSize: 13 }}>{message}</Text> : null}
      </View>
    );
  }
  return (
    <View style={[styles.card, { borderColor: t.c.blocked, backgroundColor: t.c.surface, opacity: answered ? 0.55 : 1 }]} accessibilityLabel="Question">
      <Text style={[styles.q, { color: t.c.blocked }]}>{[].concat(prompt.question ?? []).at(-1) || message || "Needs you"}</Text>
      {prompt.options.map((o: any, i: number) => (
        <Pressable key={`${o.n}-${o.label}`} disabled={answered} onPress={() => void choose(i)} accessibilityRole="button" accessibilityLabel={`option ${o.n} ${o.label}`}
          style={[styles.opt, { borderColor: o.selected ? t.c.accent : t.c.border, backgroundColor: t.c.background }]}>
          <Text style={[styles.n, { color: t.c.idle, backgroundColor: t.c.hover }]}>{o.n}</Text>
          <Text style={{ color: t.c.foreground, fontSize: 14, flex: 1 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginVertical: 8, gap: 6 },
  q: { fontSize: 13, fontWeight: "600" },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 10, borderWidth: 1 },
  n: { width: 20, height: 20, borderRadius: 5, textAlign: "center", fontSize: 11, lineHeight: 20, overflow: "hidden" },
});
