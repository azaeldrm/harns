import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Markdown from "react-native-markdown-display";
import { changes, fileDiff, pullRequest, readFile, resolvePath, type Change, type Hunk } from "@/services/files";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";
import { Icon } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

type Tab = "files" | "changes" | "pr";

/** Files a reply links (rendered Markdown), what the agent changed (diffs), and the branch's pull request. */
export function FilesSheet() {
  const t = useTheme();
  const { machine, address, path } = useLocalSearchParams<{ machine: string; address: string; path?: string }>();
  const term = useTerminals((s) => s.byMachine[machine]?.terminals?.[address]);
  const cwd = term?.foreground?.cwd ?? term?.cwd ?? "~";
  // re-render when the link comes up (the connection itself isn't reactive)
  const linked = useMachines((st) => st.states[machine]?.state === "connected");
  const conn = linked ? links.service(machine)?.conn : undefined;
  const [tab, setTab] = useState<Tab>(path ? "files" : "changes");
  const [file, setFile] = useState<string | null>(null);
  const [list, setList] = useState<Change[] | null>(null);
  const [open, setOpen] = useState<{ path: string; hunks: Hunk[] } | null>(null);
  const [pr, setPr] = useState<any>(undefined);

  useEffect(() => { if (conn && term && path) readFile(conn, resolvePath(cwd, path)).then(setFile).catch((e) => setFile(`Couldn't read it: ${e.message}`)); }, [path, Boolean(conn && term), cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  const [listError, setListError] = useState<string | null>(null);
  /** Reads the changes, once more after a failure (a dropped exec), then says why it couldn't. */
  const readChanges = useCallback(async () => {
    if (!conn) return;
    setListError(null);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try { setList(await changes(conn, cwd)); return; } catch (e) {
        if ((e as { code?: string }).code === "not_git") { setListError(`${cwd} isn't a git repository.`); return; }
        if (attempt === 2) setListError(`Couldn't read the changes: ${(e as Error).message}`);
      }
    }
  }, [conn, cwd]);
  // Read once the link and the agent's terminal are known (before that the folder would fall back to ~), and again if
  // its folder changes; opening the sheet before the link was up left it on "Reading…" (run 16).
  const known = Boolean(conn && term);
  useEffect(() => { if (tab === "changes" && known) void readChanges(); }, [tab, known, cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (conn && term && tab === "pr" && pr === undefined) pullRequest(conn, cwd).then(setPr).catch(() => setPr(null)); }, [tab, Boolean(conn && term)]); // eslint-disable-line react-hooks/exhaustive-deps

  const md = { body: { color: t.c.foreground, fontSize: 14, lineHeight: 22 }, code_inline: { fontFamily: t.font.mono, backgroundColor: t.c.codeBg, color: t.c.codeFg }, heading1: { color: t.c.foreground, fontSize: 20 }, heading2: { color: t.c.foreground, fontSize: 15 } };
  return (
    <View style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Files">
      <View style={[styles.tabs, { borderBottomColor: t.c.border }]}>
        {(["files", "changes", "pr"] as Tab[]).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityLabel={k === "pr" ? "Pull request" : k === "files" ? "Files tab" : "Changes tab"}
            style={[styles.tab, tab === k && { borderBottomColor: t.c.accent }]}>
            <Text style={{ color: tab === k ? t.c.foreground : t.c.idle, fontSize: 13.5 }}>{k === "pr" ? "Pull request" : k === "files" ? "Files" : `Changes${list ? ` · ${list.length}` : ""}`}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {tab === "files" && (path ? (file == null ? <Text style={{ color: t.c.idle }}>Reading…</Text> : path.endsWith(".md") || path.endsWith(".mmd") ? <Markdown style={md as never}>{file}</Markdown>
          : <Text selectable style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 12 }}>{file}</Text>) : <Text style={{ color: t.c.idle }}>Tap a file a reply names to open it here.</Text>)}
        {tab === "changes" && (open ? (
          <View>
            <Pressable onPress={() => setOpen(null)} accessibilityLabel="Back to changes"><Text style={{ color: t.c.accent, marginBottom: 8 }}>‹ {open.path}</Text></Pressable>
            {open.hunks.map((h, i) => (
              <View key={i} style={[styles.diff, { borderColor: t.c.border }]} accessibilityLabel={`hunk ${i + 1}`}>
                <Text style={[styles.dl, { color: t.c.idle, backgroundColor: t.c.surface }]}>{h.header}</Text>
                {h.lines.map((l, j) => <Text key={j} style={[styles.dl, { color: t.c.foreground, backgroundColor: l.kind === "+" ? "rgba(108,196,138,0.13)" : l.kind === "-" ? "rgba(216,129,121,0.13)" : "transparent" }]}>{l.kind}{l.text}</Text>)}
              </View>
            ))}
          </View>
        ) : listError ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: t.c.blocked }}>{listError}</Text>
            <Pressable onPress={() => void readChanges()} accessibilityRole="button" accessibilityLabel="Read changes again"><Text style={{ color: t.c.accent }}>Try again</Text></Pressable>
          </View>
        ) : list == null ? <Text style={{ color: t.c.idle }}>Reading…</Text> : list.length === 0 ? <Text style={{ color: t.c.idle }}>No changes in {cwd}.</Text> : list.map((c) => (
          <Pressable key={c.path} onPress={() => conn && fileDiff(conn, cwd, c.path).then((hunks) => setOpen({ path: c.path, hunks }))} accessibilityLabel={`change ${c.path}`} style={[styles.chg, { borderBottomColor: t.c.lineSoft }]}>
            <Icon name="file" size={15} />
            <Text style={{ color: t.c.foreground, fontFamily: t.font.mono, fontSize: 13, flex: 1 }} numberOfLines={1}>{c.path}</Text>
            <Text style={{ color: t.c.done, fontSize: 12 }}>+{c.added}</Text>
            <Text style={{ color: t.c.blocked, fontSize: 12 }}>−{c.removed}</Text>
          </Pressable>
        )))}
        {tab === "pr" && (pr === undefined ? <Text style={{ color: t.c.idle }}>Looking…</Text> : pr ? (
          <View style={{ gap: 6 }}><Text style={{ color: t.c.foreground, fontSize: 15 }}>#{pr.number} {pr.title}</Text><Text style={{ color: t.c.idle }}>{pr.state} · {pr.url}</Text></View>
        ) : <Text style={{ color: t.c.idle }}>No pull request for this branch.</Text>)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 12 },
  tabs: { flexDirection: "row", gap: 4, paddingHorizontal: 16, borderBottomWidth: 1 },
  tab: { paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  diff: { borderWidth: 1, borderRadius: 10, overflow: "hidden", marginBottom: 10 },
  dl: { fontFamily: "monospace", fontSize: 11.5, paddingHorizontal: 10, lineHeight: 18 },
  chg: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 1 },
});
