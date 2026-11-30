import { memo, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import Markdown from "react-native-markdown-display";
import { KINDS, stepText, summary } from "@harns/core/model/chat/transcript.js";
import { Icon, type IconName } from "../Icon";
import { useSettings } from "@/stores";
import { MONO_FONTS, useTheme } from "../theme";

/** One shaped row of a session (core/model/chat/session.js): a message, a group of steps, the turn's stats, a note. */
export const Row = memo(function Row({ row, onFile }: { row: any; onFile?: (path: string) => void }) {
  if (row.kind === "message") return row.role === "user" ? <UserBubble text={row.text} /> : <Assistant text={row.text} onFile={onFile} />;
  if (row.kind === "tools") return <Steps calls={row.calls} />;
  if (row.kind === "stats") return <Stats row={row} />;
  return null;
}, (a, b) => a.row.key === b.row.key && a.onFile === b.onFile); // a row's key digests its content

function UserBubble({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={[styles.user, { backgroundColor: t.c.raised, borderColor: t.c.lineSoft }]} accessibilityLabel={`you: ${text.slice(0, 80)}`}>
      <Text style={[styles.body, { color: t.c.foreground, fontFamily: t.font.ui }]} selectable>{text}</Text>
    </View>
  );
}

/** File paths a reply names (`web/main.js`, `/srv/x/STORY.md`), for the chips under it. */
export function linkedFiles(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/`([^`\s]+\.(?:md|mmd|ts|tsx|js|py|json|ya?ml|toml|txt|sh|rs|go|css|html))`/g)) found.add(m[1]);
  for (const m of text.matchAll(/\]\(<?([^)>\s]+\.(?:md|mmd))(?::\d+)?>?\)/g)) found.add(m[1]);
  return [...found].slice(0, 6);
}

function Assistant({ text, onFile }: { text: string; onFile?: (p: string) => void }) {
  const t = useTheme();
  const mono = MONO_FONTS[useSettings((s) => s.terminalFont)] ?? t.font.mono;
  const md = useMemo(() => ({
    body: { color: t.c.foreground, fontFamily: t.font.ui, fontSize: 14.5, lineHeight: 22 },
    code_inline: { fontFamily: mono, fontSize: 12.5, backgroundColor: t.c.codeBg, color: t.c.codeFg, borderRadius: 4, paddingHorizontal: 4 },
    code_block: { fontFamily: mono, fontSize: 12, backgroundColor: t.c.canvas, color: t.c.foreground, borderRadius: 8, borderWidth: 1, borderColor: t.c.border, padding: 10 },
    fence: { fontFamily: mono, fontSize: 12, backgroundColor: t.c.canvas, color: t.c.foreground, borderRadius: 8, borderWidth: 1, borderColor: t.c.border, padding: 10 },
    link: { color: t.c.accent },
    heading1: { fontSize: 18, ...t.font.faces.semibold, color: t.c.foreground },
    heading2: { fontSize: 16, ...t.font.faces.semibold, color: t.c.foreground },
    strong: t.font.faces.semibold,
    bullet_list_icon: { color: t.c.idle },
    blockquote: { backgroundColor: t.c.surface, borderLeftColor: t.c.border },
    table: { borderColor: t.c.border }, tr: { borderColor: t.c.border },
  }), [t, mono]);
  const files = linkedFiles(text);
  return (
    <View style={styles.assistant}>
      <Markdown style={md as never}>{text}</Markdown>
      {files.length > 0 && (
        <View style={styles.files}>
          {files.map((f) => (
            <Pressable key={f} onPress={() => onFile?.(f)} accessibilityLabel={`open ${f}`} style={[styles.file, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
              <Icon name={f.endsWith(".md") ? "file-text" : "file"} size={15} />
              <Text style={{ color: t.c.foreground, fontSize: 12.5 }} numberOfLines={1}>{f.split("/").slice(-2).join("/")}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** A run of tool calls and thoughts as one line ("Ran 2 commands, edited main.js"); tap for the steps. */
function Steps({ calls }: { calls: any[] }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const icon = ((KINDS as any)[calls.find((c) => c.k !== "think")?.k]?.icon ?? "brain") as IconName;
  return (
    <View>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={summary(calls)} style={styles.stepsHead}>
        <Icon name={icon} size={15} />
        <Text style={{ color: t.c.idle, fontSize: 13, flex: 1 }} numberOfLines={1}>{summary(calls)}</Text>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
      </Pressable>
      {open && calls.map((c, i) => {
        const { text } = stepText(c, false);
        return (
          <View key={i} style={[styles.step, { borderLeftColor: t.c.border }]}>
            <Text style={{ color: t.c.foreground, fontSize: 12.5, fontWeight: "500" }} numberOfLines={2}>{c.k === "think" ? "Thought" : `${c.t ?? c.k}${c.d ? ` ${c.d}` : ""}`}</Text>
            {text ? <Text style={{ color: t.c.idle, fontSize: 11.5, fontFamily: t.font.mono }} numberOfLines={8}>{text}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

function Stats({ row }: { row: { secs: number | null; out: number; tps: number | null } }) {
  const t = useTheme();
  const parts = [row.secs != null ? `${Math.round(row.secs)}s` : null, row.out ? `${row.out.toLocaleString()} tokens` : null, row.tps ? `${Math.round(row.tps)}tk/s` : null].filter(Boolean);
  return parts.length ? <Text style={[styles.stats, { color: t.c.dim }]} accessibilityLabel={`turn ${parts.join(", ")}`}>{parts.join(" · ")}</Text> : null;
}

const styles = StyleSheet.create({
  user: { alignSelf: "flex-end", maxWidth: "86%", borderRadius: 18, borderBottomRightRadius: 6, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14, marginVertical: 6 },
  body: { fontSize: 14.5, lineHeight: 21 },
  assistant: { marginVertical: 4 },
  files: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  file: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, maxWidth: "100%" },
  stepsHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  step: { borderLeftWidth: 1, marginLeft: 7, paddingLeft: 12, paddingVertical: 4, gap: 2 },
  stats: { fontSize: 11.5, marginTop: 2, marginBottom: 6 },
});
