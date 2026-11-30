import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { askWatchPermissions, watchPermissionsGranted } from "@/services/watch-permissions";
import { links } from "@/services/links";
import { useMachines, useSettings } from "@/stores";
import { UI_FONT_CHOICES, type Settings } from "@/stores/settings";
import { PictureCard, Toggle } from "@/ui/components";
import { Scene } from "@/ui/motion/Scene";
import { MachinesSettings } from "@/ui/screens/MachinesSettings";
import { themeFor, useTheme } from "@/ui/theme";
import { useTopInset } from "@/ui/insets";

const COLOURS: { key: Settings["colors"]; label: string }[] = [{ key: "mono", label: "Monochrome" }, { key: "harns", label: "harns" }, { key: "lively", label: "Lively" }];
const SCENES: { key: Settings["scene"]; label: string }[] = [{ key: "shark", label: "Sharks" }, { key: "sky", label: "Night sky" }, { key: "rain", label: "Rain" }];
export const FONT_CHOICES = ["Geist Mono", "JetBrains Mono"] as const;
export const IDLE_STOP_MIN = [2, 5, 10, 15] as const;
export const MAX_HOURS = [1, 2, 4] as const;

/** One row: a label (and hint) with its control on the right, or below it when `stacked` (a longer set of choices). */
function Row({ label, hint, children, dim, stacked }: { label: string; hint?: string; children: ReactNode; dim?: boolean; stacked?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.sw, stacked && styles.stacked, { borderBottomColor: t.c.lineSoft, opacity: dim ? 0.4 : 1 }]}>
      <View style={stacked ? { paddingBottom: 8 } : { flex: 1, paddingRight: 12 }}>
        <Text style={{ color: t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }}>{label}</Text>
        {hint ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** A small set of choices as pills (default view, font, watcher timings). */
function Choices<T extends string | number>({ items, value, onChange, label, format = String, disabled }: { items: readonly T[]; value: T; onChange: (v: T) => void; label: string; format?: (v: T) => string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.choices} accessibilityLabel={label}>
      {items.map((v) => (
        <Pressable key={String(v)} disabled={disabled} onPress={() => onChange(v)} accessibilityRole="radio" accessibilityState={{ selected: v === value, disabled }} accessibilityLabel={`${label} ${format(v)}`}
          style={[styles.choice, { borderColor: v === value ? t.c.accent : t.c.border, backgroundColor: v === value ? t.c.selected : t.c.surface }]}>
          <Text style={{ color: v === value ? t.c.foreground : t.c.idle, fontSize: 12.5 }}>{format(v)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A colours card: a few bars drawn in that theme's own colours, like the mockup's. */
function ColourPreview({ name }: { name: Settings["colors"] }) {
  const c = themeFor(name).c;
  const bars: [string, `${number}%`][] = [[c.accent, "60%"], [c.border, "80%"], [c.working, "40%"], [c.blocked, "30%"]];
  return (
    <View style={styles.pv}>
      {bars.map(([bg, w], i) => <View key={i} style={{ height: 5, borderRadius: 3, width: w, backgroundColor: bg }} />)}
    </View>
  );
}

/** Settings (SPEC §7, §8): colours, chat, notifications and the watcher, machines, about; every change applies at once. */
export function SettingsScreen() {
  const t = useTheme();
  const top = useTopInset();
  // the prompts are offered only while one of them is missing; checked again whenever harns comes back to the front
  const [granted, setGranted] = useState(true);
  const recheck = useCallback(async () => setGranted(await watchPermissionsGranted()), []);
  useEffect(() => { void recheck(); const sub = AppState.addEventListener("change", (st) => { if (st === "active") void recheck(); }); return () => sub.remove(); }, [recheck]);
  const s = useSettings();
  const set = s.update;
  const machines = useMachines((m) => m.machines);
  const [versions, setVersions] = useState<Record<string, string>>({});
  useFocusEffect(useCallback(() => {
    for (const m of useMachines.getState().machines) {
      links.service(m.id)?.conn?.call("server.status", {}).then((r: any) => setVersions((v) => ({ ...v, [m.id]: r?.version ?? "?" }))).catch(() => {});
    }
  }, []));
  const h = (text: string) => <Text style={[styles.h5, { color: t.c.idle }]}>{text}</Text>;
  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={styles.body} accessibilityLabel="Settings">
      <Text style={[styles.title, { color: t.c.foreground, fontWeight: "600" }]}>Settings</Text>

      {h("Colours")}
      <View style={styles.cards}>
        {COLOURS.map((c) => (
          <PictureCard key={c.key} selected={s.colors === c.key} label={c.label} onPress={() => set({ colors: c.key })} style={styles.card}>
            <ColourPreview name={c.key} />
          </PictureCard>
        ))}
      </View>

      {h("Chat")}
      <Row label="Open agents as a chat" hint="Else their terminal"><Toggle label="Open agents as a chat" value={s.openAsChat} onChange={(v) => set({ openAsChat: v })} /></Row>
      <Row label="Default view" hint="For agents harns can read" dim={!s.openAsChat}>
        <Choices label="Default view" items={["chat", "terminal"] as const} value={s.defaultView} onChange={(v) => set({ defaultView: v })} format={(v) => (v === "chat" ? "Chat" : "Terminal")} disabled={!s.openAsChat} />
      </Row>
      <Row label="Animated background"><Toggle label="Animated background" value={s.animatedBackground} onChange={(v) => set({ animatedBackground: v })} /></Row>
      <View style={styles.cards}>
        {SCENES.map((c) => (
          <PictureCard key={c.key} selected={s.animatedBackground && s.scene === c.key} label={c.label} onPress={() => set({ scene: c.key, animatedBackground: true })} style={styles.card}>
            <View style={[styles.scene, { backgroundColor: t.c.canvas }]}><Scene kind={c.key} preview /></View>
          </PictureCard>
        ))}
      </View>
      <Row label="Interface font" hint="Every label, the tree and chat" stacked>
        <Choices label="Interface font" items={UI_FONT_CHOICES} value={s.font} onChange={(v) => set({ font: v })} />
      </Row>
      <Row label="Terminal font" hint="Also code in chats"><Choices label="Terminal font" items={FONT_CHOICES} value={s.terminalFont} onChange={(v) => set({ terminalFont: v })} /></Row>

      {h("Notifications")}
      <Row label="When an agent needs you" hint="Questions and permission prompts"><Toggle label="When an agent needs you" value={s.notifyNeedsYou} onChange={(v) => set({ notifyNeedsYou: v })} /></Row>
      <Row label="When an agent finishes"><Toggle label="When an agent finishes" value={s.notifyDone} onChange={(v) => set({ notifyDone: v })} /></Row>
      <Row label="Stop watching after idle" hint="In the background, once every agent is idle">
        <Choices label="Stop watching after" items={IDLE_STOP_MIN} value={s.watchIdleStopMin as (typeof IDLE_STOP_MIN)[number]} onChange={(v) => set({ watchIdleStopMin: v })} format={(v) => `${v}m`} />
      </Row>
      <Row label="Watch at most">
        <Choices label="Watch at most" items={MAX_HOURS} value={s.watchMaxHours as (typeof MAX_HOURS)[number]} onChange={(v) => set({ watchMaxHours: v })} format={(v) => `${v}h`} />
      </Row>
      {!granted && (
        <Pressable onPress={() => void askWatchPermissions().then(() => setTimeout(() => void recheck(), 1500))} accessibilityRole="button" accessibilityLabel="Allow notifications and background">
          <Text style={{ color: t.c.accent, fontSize: 13.5, paddingVertical: 10 }}>Allow notifications and running in the background…</Text>
        </Pressable>
      )}

      {h("Usage")}
      <Row label="Usage under the tree"><Toggle label="Usage under the tree" value={s.usagePlace === "strip"} onChange={(v) => set({ usagePlace: v ? "strip" : "off" })} /></Row>

      {h("Machines")}
      <MachinesSettings />

      {h("About")}
      <View style={{ gap: 4 }} accessibilityLabel="About">
        <Text style={{ color: t.c.foreground, fontSize: 13.5 }}>harns {Constants.expoConfig?.version ?? "0.1.0"}</Text>
        <Text style={{ color: t.c.idle, fontSize: 12.5 }}>Expo SDK {Constants.expoConfig?.sdkVersion ?? "?"}</Text>
        {machines.map((m) => <Text key={m.id} style={{ color: t.c.idle, fontSize: 12.5 }} accessibilityLabel={`hc on ${m.name}`}>{m.name}: hc {versions[m.id] ?? "—"}</Text>)}
      </View>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, paddingTop: 22, paddingBottom: 40 },
  title: { fontSize: 20, marginBottom: 2 },
  h5: { marginTop: 18, marginBottom: 8, fontSize: 12, fontWeight: "500" },
  cards: { flexDirection: "row", gap: 8, marginVertical: 6 },
  card: { flex: 1 },
  pv: { height: 74, borderRadius: 8, backgroundColor: "#080a0b", padding: 7, gap: 5, overflow: "hidden" },
  scene: { height: 54, borderRadius: 8, overflow: "hidden" },
  sw: { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: { height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
