import { useLocalSearchParams } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import Markdown from "react-native-markdown-display";
import { fenceRule, markdownParser, openLink } from "@/ui/chat/rows";
import { isImagePath } from "@/ui/chat/links";
import { changes, fileDiff, listDir, pullRequest, readFile, resolvePath, type Change, type DiffLine, type Entry, type Hunk } from "@/services/files";
import { fetchPreview } from "@/services/sent-images";
import { links } from "@/services/links";
import { useMachines, useSettings, useTerminals } from "@/stores";
import { Icon } from "@/ui/Icon";
import { MONO_FONTS, useTheme } from "@/ui/theme";
import { ScrollView } from "@/ui/still";
import { background } from "@/services/background";

type Tab = "files" | "changes" | "pr";

const isMarkdown = (p: string) => /\.(md|mmd|markdown)$/i.test(p);
const isRasterImage = (p: string) => /\.(png|jpe?g|gif|webp)$/i.test(p);

/**
 * The agent's folder as a lazy tree (as the desktop's Files panel: folders open on tap, changed files marked) with a
 * file opened rendered (Markdown) or as text; what the agent changed, as diffs; and the branch's pull request.
 */
export function FilesSheet() {
  const t = useTheme();
  const mono = MONO_FONTS[useSettings((s) => s.terminalFont)] ?? t.font.mono;
  const { machine, address, path, tab: asked } = useLocalSearchParams<{ machine: string; address: string; path?: string; tab?: Tab }>();
  const term = useTerminals((s) => s.byMachine[machine]?.terminals?.[address]);
  const cwd = term?.foreground?.cwd ?? term?.cwd ?? "~";
  // re-render when the link comes up (the connection itself isn't reactive)
  const linked = useMachines((st) => st.states[machine]?.state === "connected");
  const conn = linked ? links.service(machine)?.conn : undefined;
  const known = Boolean(conn && term);
  // opened on the tab picked from the chat's ⋯ menu; a file link opens Files
  const [tab, setTab] = useState<Tab>(path ? "files" : asked === "files" || asked === "pr" ? asked : "changes");

  // ── Files: the folder tree and an opened file ──
  const [entries, setEntries] = useState<Record<string, Entry[] | "error">>({});
  const [openDirs, setOpenDirs] = useState<Set<string>>(() => new Set());
  const [viewing, setViewing] = useState<{ path: string; text: string | null; image?: string | null } | null>(null);
  const load = useCallback(async (dir: string) => {
    if (!conn) return;
    try { const list = await listDir(conn, dir); setEntries((e) => ({ ...e, [dir]: list })); } catch { setEntries((e) => ({ ...e, [dir]: "error" })); }
  }, [conn]);
  useEffect(() => { if (known && tab === "files" && !entries[cwd]) background(load(cwd)); }, [known, tab, cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  const openFile = useCallback((p: string) => {
    if (!conn) return;
    setViewing({ path: p, text: null });
    if (isRasterImage(p)) {
      background(fetchPreview(conn, machine, p).then((uri) => setViewing((v) => (v?.path === p
        ? (uri ? { path: p, text: "", image: uri } : { path: p, text: "Couldn't load this image (missing or over 6 MB)." })
        : v))));
      return;
    }
    const show = (text: string) => setViewing((v) => (v?.path === p ? { path: p, text } : v)); // unless it was closed, or another opened
    readFile(conn, p).then(show).catch((e) => show(`Couldn't read it: ${e.message}`));
  }, [conn, machine]);
  // a file a reply named opens straight away
  useEffect(() => { if (known && path) openFile(resolvePath(cwd, path)); }, [path, known, cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (dir: string) => setOpenDirs((s) => {
    const next = new Set(s);
    if (next.has(dir)) next.delete(dir); else { next.add(dir); if (!entries[dir]) background(load(dir)); }
    return next;
  });

  // ── Changes ──
  // by folder, so a reply for the folder the agent left can't stand in for the one it's in
  const [lists, setLists] = useState<Record<string, Change[]>>({});
  const list = lists[cwd] ?? null;
  const [open, setOpen] = useState<{ path: string; hunks: Hunk[] | null } | null>(null);
  const [listErrors, setListErrors] = useState<Record<string, string | null>>({});
  const listError = listErrors[cwd] ?? null;
  /** Reads the changes, once more after a failure (a dropped exec), then says why it couldn't. */
  const readChanges = useCallback(async () => {
    if (!conn) return;
    const setListError = (why: string | null) => setListErrors((e) => ({ ...e, [cwd]: why }));
    setListError(null);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try { const found = await changes(conn, cwd); setLists((l) => ({ ...l, [cwd]: found })); return; } catch (e) {
        if ((e as { code?: string }).code === "not_git") { setListError(`${cwd} isn't a git repository.`); return; }
        if (attempt === 2) setListError(`Couldn't read the changes: ${(e as Error).message}`);
      }
    }
  }, [conn, cwd]);
  // Read once the link and the agent's terminal are known (before that the folder would fall back to ~), and again if
  // its folder changes; the Files tab reads them too, for its marks.
  useEffect(() => { if (known && list == null) background(readChanges()); }, [known, cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks = useMemo(() => new Map((list ?? []).map((c) => [`${cwd.replace(/\/+$/, "")}/${c.path}`, c.status])), [list, cwd]);
  const showDiff = (c: Change) => {
    if (!conn) return;
    setOpen({ path: c.path, hunks: null });
    const show = (hunks: Hunk[]) => setOpen((o) => (o?.path === c.path ? { path: c.path, hunks } : o));
    fileDiff(conn, cwd, c.path).then(show).catch(() => show([]));
  };

  // ── Pull request ──
  const [prs, setPrs] = useState<Record<string, any>>({});
  const pr = prs[cwd];
  useEffect(() => {
    if (!conn || !known || tab !== "pr" || pr !== undefined) return;
    background(pullRequest(conn, cwd).catch(() => null).then((found) => setPrs((p) => ({ ...p, [cwd]: found }))));
  }, [tab, known, conn, cwd, pr]);

  const md = useMemo(() => ({
    body: { color: t.c.foreground, fontFamily: t.font.ui, fontSize: 14, lineHeight: 22 },
    code_inline: { fontFamily: mono, backgroundColor: t.c.codeBg, color: t.c.codeFg },
    fence: { fontFamily: mono, fontSize: 12, backgroundColor: t.c.canvas, color: t.c.foreground, borderColor: t.c.border },
    heading1: { color: t.c.foreground, fontSize: 20, ...t.font.faces.semibold, marginTop: 6, marginBottom: 8 },
    heading2: { color: t.c.foreground, fontSize: 16, ...t.font.faces.semibold, marginTop: 16, marginBottom: 6 },
    heading3: { color: t.c.foreground, fontSize: 14.5, ...t.font.faces.semibold, marginTop: 12, marginBottom: 4 },
    strong: t.font.faces.semibold,
    table: { borderColor: t.c.border }, tr: { borderColor: t.c.border }, link: { color: t.c.accent },
  }), [t, mono]);

  /** The folder's rows, depth-first through the open folders. */
  const treeRows = useMemo(() => {
    const out: { e: Entry; depth: number }[] = [];
    const walk = (dir: string, depth: number) => {
      const list = entries[dir];
      if (!Array.isArray(list)) return;
      for (const e of list) { out.push({ e, depth }); if (e.dir && openDirs.has(e.path)) walk(e.path, depth + 1); }
    };
    walk(cwd, 0);
    return out;
  }, [entries, openDirs, cwd]);

  return (
    <View style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Files">
      <View style={[styles.tabs, { borderBottomColor: t.c.border }]}>
        {(["files", "changes", "pr"] as Tab[]).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityLabel={k === "pr" ? "Pull request" : k === "files" ? "Files tab" : "Changes tab"}
            style={[styles.tab, tab === k && { borderBottomColor: t.c.accent }]}>
            <Text style={{ color: tab === k ? t.c.foreground : t.c.idle, fontSize: 13.5, fontFamily: t.font.ui }}>{k === "pr" ? "Pull request" : k === "files" ? "Files" : `Changes${list ? ` · ${list.length}` : ""}`}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {tab === "files" && (viewing ? (
          <View>
            <Pressable onPress={() => setViewing(null)} accessibilityLabel="Back to files"><Text style={[{ color: t.c.accent, marginBottom: 10 }, t.eink && styles.link]} numberOfLines={1}>‹ {viewing.path.replace(`${cwd}/`, "")}</Text></Pressable>
            {viewing.image ? (
              <Image source={{ uri: viewing.image }} style={styles.imagePreview} resizeMode="contain" accessibilityLabel={`image ${viewing.path}`} />
            ) : viewing.text == null ? <Text style={{ color: t.c.idle }}>Reading…</Text>
              : isMarkdown(viewing.path) ? <Markdown style={md as never} rules={{ fence: fenceRule }} markdownit={markdownParser} onLinkPress={(url: string) => openLink(url, (path) => openFile(resolvePath(viewing.path.replace(/\/[^/]*$/, ""), path)))}>{viewing.text}</Markdown>
              : <ScrollView horizontal><Text selectable style={{ color: t.c.foreground, fontFamily: mono, fontSize: 12, lineHeight: 18 }}>{viewing.text}</Text></ScrollView>}
          </View>
        ) : entries[cwd] === "error" ? <Text style={{ color: t.c.blocked }}>Couldn't list {cwd}.</Text>
          : !entries[cwd] ? <Text style={{ color: t.c.idle }}>Reading {cwd}…</Text>
          : (
            <View>
              <Text style={{ color: t.c.idle, fontSize: 12, marginBottom: 6 }} numberOfLines={1}>{cwd}</Text>
              {treeRows.map(({ e, depth }) => (
                <Pressable key={e.path} onPress={() => (e.dir ? toggle(e.path) : openFile(e.path))} accessibilityLabel={`${e.dir ? "folder" : "file"} ${e.name}`}
                  style={({ pressed }) => [styles.entry, { paddingLeft: 4 + depth * 16 }, pressed && !t.eink && { backgroundColor: t.c.hover }]}>
                  <Icon name={e.dir ? (openDirs.has(e.path) ? "chevron-down" : "chevron-right") : isImagePath(e.name) ? "image" : isMarkdown(e.name) ? "file-text" : "file"} size={14} />
                  <Text style={{ flex: 1, color: marks.has(e.path) ? markColor(t, marks.get(e.path)!) : t.c.foreground, fontSize: 13.5, fontFamily: t.font.ui }} numberOfLines={1}>{e.name}</Text>
                  {marks.has(e.path) && <Text style={{ color: markColor(t, marks.get(e.path)!), fontFamily: mono, fontSize: 11 }}>{marks.get(e.path)}</Text>}
                </Pressable>
              ))}
            </View>
          ))}
        {tab === "changes" && (open ? (
          <View>
            <Pressable onPress={() => setOpen(null)} accessibilityLabel="Back to changes"><Text style={[{ color: t.c.accent, marginBottom: 10 }, t.eink && styles.link]} numberOfLines={1}>‹ {open.path}</Text></Pressable>
            {open.hunks == null ? <Text style={{ color: t.c.idle }}>Reading…</Text>
              : open.hunks.length === 0 ? <Text style={{ color: t.c.idle }}>No text changes to show (binary, or nothing against HEAD).</Text>
              : open.hunks.map((h, i) => <HunkView key={i} hunk={h} index={i} mono={mono} />)}
          </View>
        ) : listError ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: t.c.blocked }}>{listError}</Text>
            <Pressable onPress={() => background(readChanges())} accessibilityRole="button" accessibilityLabel="Read changes again"><Text style={[{ color: t.c.accent }, t.eink && styles.link]}>Try again</Text></Pressable>
          </View>
        ) : list == null ? <Text style={{ color: t.c.idle }}>Reading…</Text> : list.length === 0 ? <Text style={{ color: t.c.idle }}>No changes in {cwd}.</Text> : list.map((c) => (
          <Pressable key={c.path} onPress={() => showDiff(c)} accessibilityLabel={`change ${c.path}`} style={[styles.chg, { borderBottomColor: t.c.lineSoft }]}>
            <Text style={{ width: 16, color: markColor(t, c.status), fontFamily: mono, fontSize: 11 }}>{c.status}</Text>
            <Text style={{ color: t.c.foreground, fontFamily: mono, fontSize: 13, flex: 1 }} numberOfLines={1}>{c.path}</Text>
            <Text style={{ color: t.c.done, fontSize: 12, fontFamily: mono }}>+{c.added}</Text>
            <Text style={{ color: t.c.blocked, fontSize: 12, fontFamily: mono }}>−{c.removed}</Text>
          </Pressable>
        )))}
        {tab === "pr" && (pr === undefined ? <Text style={{ color: t.c.idle }}>Looking…</Text> : pr ? (
          <View style={{ gap: 6 }}><Text style={{ color: t.c.foreground, fontSize: 15 }}>#{pr.number} {pr.title}</Text><Text style={{ color: t.c.idle }}>{pr.state} · {pr.url}</Text></View>
        ) : <Text style={{ color: t.c.idle }}>No pull request for this branch.</Text>)}
      </ScrollView>
    </View>
  );
}

/** A git status letter's colour: added/untracked green, deleted red, modified the accent. */
function markColor(t: ReturnType<typeof useTheme>, status: string) {
  if (status.includes("D")) return t.c.blocked;
  if (status.includes("A") || status.includes("?")) return t.c.done;
  return t.c.accent;
}

/**
 * One hunk as a diff reads on the desktop: its header, then each line with its old and new numbers, a coloured +/−,
 * a tinted background (green added, red removed) and no wrapping (the hunk scrolls sideways).
 */
const HunkView = memo(function HunkView({ hunk, index, mono }: { hunk: Hunk; index: number; mono: string }) {
  const t = useTheme();
  const width = String(Math.max(...hunk.lines.map((l) => Math.max(l.old ?? 0, l.new ?? 0)), 1)).length * 7.5 + 10;
  const line = (l: DiffLine, j: number) => {
    const add = l.kind === "+", del = l.kind === "-";
    const fg = add ? t.c.done : del ? t.c.blocked : t.c.idle;
    return (
      <View key={j} style={[styles.dline, { backgroundColor: add ? "rgba(76,175,110,0.16)" : del ? "rgba(224,108,96,0.16)" : "transparent" }, t.eink && { backgroundColor: "transparent" }]}>
        <Text style={[styles.num, { width, color: t.c.dim, fontFamily: mono }]}>{l.old ?? ""}</Text>
        <Text style={[styles.num, { width, color: t.c.dim, fontFamily: mono }]}>{l.new ?? ""}</Text>
        <Text style={[styles.sign, { color: fg, fontFamily: mono }, t.eink && { fontWeight: "bold" }]}>{add ? "+" : del ? "−" : " "}</Text>
        <Text style={[styles.code, { color: add || del ? t.c.foreground : t.c.idle, fontFamily: mono }]}>{l.text || " "}</Text>
      </View>
    );
  };
  return (
    <View style={[styles.diff, { borderColor: t.c.border, backgroundColor: t.c.canvas }]} accessibilityLabel={`hunk ${index + 1}`}>
      <Text style={[styles.head, { color: t.c.idle, backgroundColor: t.c.surface, fontFamily: mono }]} numberOfLines={1}>{hunk.header}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ paddingVertical: 4, minWidth: "100%" }}>{hunk.lines.map(line)}</View>
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 12 },
  link: { textDecorationLine: "underline" },
  tabs: { flexDirection: "row", gap: 4, paddingHorizontal: 16, borderBottomWidth: 1 },
  tab: { paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  entry: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingRight: 6, borderRadius: 6 },
  diff: { borderWidth: 1, borderRadius: 10, overflow: "hidden", marginBottom: 12 },
  head: { fontSize: 11, paddingHorizontal: 10, paddingVertical: 5 },
  dline: { flexDirection: "row", alignItems: "flex-start" },
  num: { fontSize: 11, lineHeight: 18, textAlign: "right", paddingRight: 6 },
  sign: { width: 14, fontSize: 12, lineHeight: 18, textAlign: "center" },
  code: { fontSize: 12, lineHeight: 18, paddingRight: 12 },
  chg: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 1 },
  imagePreview: { width: "100%", height: 420, borderRadius: 8 },
});
