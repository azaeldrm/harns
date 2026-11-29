import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { keysFor, parsePrompt, previewKey } from "@harns/core/model/chat/prompts.js";
import { HARNESSES } from "@/services/send";
import { useTheme } from "../theme";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/**
 * When the agent waits on a question (status blocked), its options read from its screen the way its harness draws them
 * (agent-chat's prompt parser); tapping one presses the keys that choose it, only while the screen still shows the
 * same question.
 */
export function QuestionCard({ conn, terminal, program, message }: { conn?: Conn; terminal: string; program: string | null; message?: string }) {
  const t = useTheme();
  const h = program ? HARNESSES[program] : null;
  const [prompt, setPrompt] = useState<any>(null);
  const [answered, setAnswered] = useState(false);
  const screen = async () => (await conn?.call("terminal.read", { terminal, lines: 0 }))?.text ?? "";

  useEffect(() => {
    let live = true;
    const tick = () => screen().then((s: string) => live && setPrompt(parsePrompt(h, s))).catch(() => {});
    tick();
    const id = setInterval(tick, 1500);
    return () => { live = false; clearInterval(id); };
  }, [terminal, program]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (i: number) => {
    const now = parsePrompt(h, await screen());
    if (!now || previewKey(now) !== previewKey(prompt)) { setPrompt(now); return; } // the question changed: don't press stale keys
    await conn?.call("terminal.keys", { terminal, keys: keysFor(h, now, i) });
    setAnswered(true);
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
