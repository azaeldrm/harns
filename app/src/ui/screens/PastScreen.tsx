import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { dayGroups, type PAST_HARNESSES } from "@harns/core/model/sidebar/past-sessions.js";
import { refreshPast, searchPast, PAST_REFRESH_MS } from "@/services/past-controller";
import { pastView, resume, runningLogs, sidebarTerms } from "@/services/past-sessions";
import { links } from "@/services/links";
import { spaceFor } from "@/services/new-agent";
import { openAgent } from "@/services/open-agent";
import { useMachines, useSessions, useTerminals } from "@/stores";
import { usePast } from "@/stores/past";
import { Chip } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { ProgramLogo, type Program } from "@/ui/ProgramLogo";
import { useTheme } from "@/ui/theme";
import { Busy, useStillScroll } from "@/ui/still";
import { useTopInset } from "@/ui/insets";
import { folderName } from "@harns/core/model/paths.js";
import { useEdgeFade } from "@/ui/useEdgeFade";
import { background } from "@/services/background";

/** herdr's program keys (past_sessions.py's `a`) as harns's logos. */
const LOGO: Record<string, Program> = { claude: "claude-code", codex: "codex", pi: "pi", opencode: "opencode", hermes: "hermes", agy: "antigravity", perplexity: "perplexity" } satisfies Record<keyof typeof PAST_HARNESSES, Program>;

/** "5m", "2h", "3d": how long ago a session was last written. */
export function age(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

const folder = (cwd: string) => folderName(cwd) || cwd;

type Item = { kind: "head"; label: string } | { kind: "row"; r: any } | { kind: "kid"; s: any; key: string };

/**
 * Past sessions (SPEC §5.7): kept per machine and searchable offline; tap one to reopen it where it ran. `onClose`: it
 * covers a tablet's machines, and closes back to them.
 */
export function PastScreen({ onClose }: { onClose?: () => void }) {
  const t = useTheme();
  const still = useStillScroll();
  const top = useTopInset();
  const { edges, moved } = useEdgeFade(Boolean(onClose));
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { kept, links: lk, reading } = usePast();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const views = useSessions((s) => s.byKey);

  useFocusEffect(useCallback(() => {
    background(refreshPast());
    const id = setInterval(() => background(refreshPast()), PAST_REFRESH_MS);
    return () => clearInterval(id);
  }, []));

  const names = useMemo(() => Object.fromEntries(machines.map((m) => [m.id, m.name])), [machines]);
  const online = useMemo(() => new Set(Object.entries(states).filter(([, s]) => s?.state === "connected").map(([id]) => id)), [states]);
  const items = useMemo<Item[]>(() => {
    // sessions still running as agents: from the chats read here, else matched to their terminals
    const live = runningLogs(kept, byMachine, views);
    const rows = pastView(kept, online, live, lk, sidebarTerms(byMachine), searchPast(q, kept, lk));
    const out: Item[] = [];
    for (const g of dayGroups(rows, Date.now())) {
      out.push({ kind: "head", label: g.label });
      for (const r of g.items as any[]) {
        out.push({ kind: "row", r });
        const key = r.kind === "group" ? r.key : "";
        if (r.kind === "group" && (open[key] || r.opened)) for (const s of r.kids) out.push({ kind: "kid", s, key: `${key}:${s.id}` });
      }
    }
    return out;
  }, [kept, online, lk, byMachine, views, q, open]);

  const reopen = async (s: any) => {
    const conn = links.service(s.machine)?.conn;
    if (!conn || s.offline) return;
    setBusy(s.id); setNote(null);
    try {
      const address = await resume(conn, s, spaceFor(Object.values(byMachine[s.machine]?.terminals ?? {})));
      openAgent(s.machine, address);
    } catch (e) {
      setNote(`Couldn't reopen it: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };

  const session = (s: any, sub: { count?: number; key?: string; live?: any } = {}, kid = false) => (
    <Pressable onPress={() => background(reopen(s))} disabled={s.offline || busy != null} accessibilityRole="button" accessibilityLabel={`session ${s.title || folder(s.cwd)}`}
      style={({ pressed }) => [styles.ps, kid && styles.kid, { opacity: s.offline && !t.eink ? 0.45 : 1 }, pressed && !t.eink && { backgroundColor: t.c.selected }]}>
      <View style={{ marginTop: 2 }}><ProgramLogo program={LOGO[s.a] ?? "claude-code"} size={kid ? 16 : 20} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.t}>
          <Text numberOfLines={1} style={{ flex: 1, color: t.eink && s.offline ? t.c.dim : t.c.foreground, fontSize: kid ? 13.5 : 14.5, fontFamily: t.font.ui }}>{s.title || folder(s.cwd)}</Text>
          {/* a sub-agent's row has no chip to say it's offline: under E Ink, which doesn't fade it, its age's place does */}
          {busy === s.id ? <Busy size="small" color={t.c.idle} /> : <Text style={{ color: t.c.dim, fontSize: 12 }}>{t.eink && kid && s.offline ? "offline" : age(s.at)}</Text>}
        </View>
        {!kid && <View style={{ flexDirection: "row", marginTop: 5 }}><Chip icon="server" label={`${names[s.machine] ?? s.machine} · ${folder(s.cwd)}${s.offline ? " · offline" : ""}`} /></View>}
        {sub.count ? (
          <Pressable onPress={() => setOpen((o) => ({ ...o, [sub.key!]: !o[sub.key!] }))} accessibilityLabel={`${sub.count} sub-agents`} style={styles.sub} hitSlop={8}>
            <View style={{ transform: [{ rotate: open[sub.key!] ? "90deg" : "0deg" }] }}><Icon name="chevron-right" size={13} color={t.c.idle} /></View>
            <Text style={{ color: t.c.idle, fontSize: 12 }}>{sub.count} sub-agent{sub.count === 1 ? "" : "s"}{sub.live ? " · running" : ""}</Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );

  const render = ({ item }: { item: Item }) => {
    if (item.kind === "head") return <Text style={[styles.grp, { color: t.c.idle }]}>{item.label}</Text>;
    if (item.kind === "kid") return session(item.s, {}, true);
    const r = item.r;
    if (r.kind === "session") return session(r.s);
    if (r.head) return session(r.head, { count: r.kids.length, key: r.key });
    // the session that started them is still running: tap goes to it
    const [mid, address] = String(r.live.address).split("/");
    return (
      <Pressable onPress={() => openAgent(mid, address)} style={styles.ps} accessibilityLabel={`running ${r.live.title}`}>
        <View style={{ marginTop: 2 }}><ProgramLogo program={LOGO[r.live.a] ?? "claude-code"} size={20} /></View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: t.c.foreground, fontSize: 14.5 }}>{r.live.title}</Text>
          <Pressable onPress={() => setOpen((o) => ({ ...o, [r.key]: !o[r.key] }))} style={styles.sub} accessibilityLabel={`${r.kids.length} sub-agents`}>
            <Text style={{ color: t.c.idle, fontSize: 12 }}>running · {r.kids.length} finished sub-agent{r.kids.length === 1 ? "" : "s"}</Text>
          </Pressable>
        </View>
      </Pressable>
    );
  };

  const anyReading = Object.values(reading).some(Boolean);
  return (
    <View style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} accessibilityLabel="Past sessions">
      <View style={styles.bar}>
        <Text style={{ color: t.c.foreground, fontSize: 20, fontWeight: "600", flex: 1 }}>Past sessions</Text>
        <Pressable accessibilityLabel="Refresh" onPress={() => background(refreshPast())} style={styles.ib}>
          {anyReading ? <Busy size="small" color={t.c.idle} /> : <Icon name="restart" size={20} />}
        </Pressable>
        {onClose && <Pressable accessibilityRole="button" accessibilityLabel="Close past sessions" onPress={onClose} style={styles.ib}><Icon name="x" size={20} /></Pressable>}
      </View>
      <View style={[styles.search, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <Icon name="search" size={18} color={t.c.idle} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search sessions" placeholderTextColor={t.c.dim} accessibilityLabel="Search sessions" testID="field-search-sessions"
          style={{ flex: 1, color: t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }} autoCorrect={false} />
      </View>
      {note ? <Text style={{ color: t.c.blocked, fontSize: 12.5, marginHorizontal: 18 }}>{note}</Text> : null}
      <FlatList {...still} data={items} keyExtractor={(i, n) => (i.kind === "head" ? `h:${i.label}` : i.kind === "kid" ? i.key : `r:${i.r.kind === "group" ? i.r.key : `${i.r.s.machine}|${i.r.s.a}|${i.r.s.id}`}`) + `:${n}`}
        fadingEdgeLength={edges} scrollEventThrottle={16} onScroll={(e) => moved({ y: e.nativeEvent.contentOffset.y })}
        onLayout={(e) => moved({ viewport: e.nativeEvent.layout.height })} onContentSizeChange={(_w, h) => moved({ content: h })}
        renderItem={render} accessibilityLabel="Sessions" keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={{ color: t.c.idle, textAlign: "center", marginTop: 48 }}>{q ? `Nothing matches “${q}”.` : anyReading ? "Reading sessions…" : "No past sessions yet."}</Text>} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 18 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  search: { marginHorizontal: 16, marginTop: 4, marginBottom: 10, height: 44, borderRadius: 22, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16 },
  grp: { paddingTop: 10, paddingBottom: 4, paddingHorizontal: 18, fontSize: 12, fontWeight: "500" },
  ps: { flexDirection: "row", gap: 12, paddingVertical: 9, paddingHorizontal: 18 },
  kid: { paddingLeft: 50, paddingVertical: 6 },
  t: { flexDirection: "row", gap: 8, alignItems: "center" },
  sub: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
});
