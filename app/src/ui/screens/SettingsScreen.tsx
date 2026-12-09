import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { askWatchPermissions, watchPermissionsGranted } from "@/services/watch-permissions";
import { links } from "@/services/links";
import type { ModelId, ModelState } from "harns-voice";
import { MODELS, MODEL_NAMES, deleteModel, dictationLine, downloadModel, effectiveEngine, npuSupported, sizeLabel, useModelStates } from "@/services/voice";
import { useDictation, useMachines, useSettings } from "@/stores";
import { UI_FONT_CHOICES, VOICE_ENGINES, type Settings } from "@/stores/settings";
import { PictureCard, Toggle } from "@/ui/components";
import { MachinesSettings } from "@/ui/screens/MachinesSettings";
import { themeFor, useTheme } from "@/ui/theme";
import { useTopInset } from "@/ui/insets";
import { background } from "@/services/background";

const COLOURS: { key: Settings["colors"]; label: string }[] = [{ key: "mono", label: "Monochrome" }, { key: "harns", label: "harns" }, { key: "lively", label: "Lively" }];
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

/** What the model row says under its name: where the download is, or that it's on the phone and its size. */
export function modelLine(m: ModelState, includesWhisper = false): string {
  const note = includesWhisper && m.model === "whisperNpu" ? " (includes Whisper)" : "";
  const of = `${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}${note}`;
  switch (m.status) {
    case "ready": return `On this phone · ${sizeLabel(m.bytes)}`;
    case "downloading": return `Downloading ${m.percent}% · ${of}`;
    case "waiting": return `Waiting for Wi-Fi${m.bytes ? ` · ${of}` : ""}`;
    case "paused": return `Paused at ${m.percent}% · ${of}`;
    case "failed":
      if (m.problem === "unavailable") return m.model === "whisperNpu" ? "Download not available: Qualcomm moved or changed the file" : `Download stopped: the file is unavailable${m.bytes ? ` · ${of}` : ""}`;
      return `Download stopped: ${m.problem === "space" ? "not enough space" : m.problem === "connection" ? "no connection" : "the server failed"}${m.bytes ? ` · ${of}` : ""}`;
    default: return `Not downloaded · ${sizeLabel(m.size)}${note}`;
  }
}

/** What sets each model apart, in a few words (measured on an S24 Ultra). */
const MODEL_HINTS: Record<ModelId, string> = {
  whisper: "Slower. Listens for names from the chat, such as files and machines.",
  nano: "Faster. Can't listen for names, so it corrects the spelling of ones it recognises.",
  whisperNpu: "Fastest. Listens for names as Whisper does, with slightly more slips.",
};

/** One speech model in Settings: what it's like, where its download is, and its download and delete. */
function SpeechModel({ model, off, includesWhisper = false }: { model: ModelState; off: boolean; includesWhisper?: boolean }) {
  const t = useTheme();
  const name = MODEL_NAMES[model.model];
  const gone = () => background(deleteModel(model.model));
  const deleteNote = model.model === "whisperNpu"
    ? `Frees ${sizeLabel(model.bytes)} (Whisper stays). To use it again, download it again.`
    : `Frees ${sizeLabel(model.bytes)}. To use it again, download it again.`;
  const remove = () => model.status === "ready"
    ? Alert.alert(`Delete ${name}?`, deleteNote, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: gone },
    ])
    : Alert.alert(`Stop downloading ${name}?`, `What's downloaded (${sizeLabel(model.bytes)}) is deleted.`, [
      { text: "Keep downloading", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: gone },
    ]);
  const link = (label: string, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} ${name}`} hitSlop={8} disabled={off}>
      <Text style={{ color: t.c.accent, fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.sw, styles.stacked, { borderBottomColor: t.c.lineSoft, opacity: off ? 0.4 : 1 }]} accessibilityLabel={`${name} model`}>
      <Text style={{ color: t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }}>{name}</Text>
      <Text style={{ color: t.c.idle, fontSize: 12 }}>{MODEL_HINTS[model.model]}</Text>
      <Text style={{ color: t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{modelLine(model, includesWhisper)}</Text>
      {model.status === "downloading" || model.status === "waiting" || model.status === "paused" ? (
        <View style={[styles.track, { backgroundColor: t.c.hover }]}><View style={{ width: `${model.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} /></View>
      ) : null}
      <View style={styles.links}>
        {model.status === "absent" ? link("Download", () => downloadModel(model.model)) : null}
        {model.status === "paused" || model.status === "failed" ? link(model.status === "paused" ? "Resume" : model.problem === "unavailable" ? "Check again" : "Try again", () => downloadModel(model.model)) : null}
        {model.status === "waiting" ? link("Use mobile data", () => downloadModel(model.model, true)) : null}
        {model.status !== "absent" ? link(model.status === "ready" ? "Delete" : "Cancel download", remove) : null}
      </View>
    </View>
  );
}

/** Settings › Voice input: the chat's mic, who writes the words, how the last dictation went, and the on-phone models. */
function VoiceSettings({ h }: { h: (text: string) => ReactNode }) {
  const t = useTheme();
  const s = useSettings();
  const models = useModelStates();
  const npu = npuSupported();
  const engines = VOICE_ENGINES.filter((e) => npu || e !== "whisperNpu");
  const availableModels = MODELS.filter((m) => npu || m !== "whisperNpu");
  const last = useDictation((d) => d.last);
  const off = !s.voiceInput;
  return (
    <>
      {h("Voice input")}
      <Row label="Mic in the chat" hint="Speak into the box"><Toggle label="Mic in the chat" value={s.voiceInput} onChange={(v) => s.update({ voiceInput: v })} /></Row>
      <Row label="Speech to text" hint={npu ? "Whisper, Cohere nano and Whisper on NPU run on this phone, once downloaded. Hex is its own app." : "Whisper and Cohere nano run on this phone, once downloaded. Hex is its own app."} dim={off} stacked>
        <Choices label="Speech to text" items={engines} value={effectiveEngine(s.voiceEngine, npu)} onChange={(v) => s.update({ voiceEngine: v })} disabled={off}
          format={(v) => (v === "hex" ? "Hex" : MODEL_NAMES[v])} />
        {last ? <Text style={{ color: t.c.idle, fontSize: 12, marginTop: 8 }} accessibilityLabel="Last dictation">{`Last dictation: ${dictationLine(last)}`}</Text> : null}
      </Row>
      <Row label="Send as soon as it's written" hint={s.voiceAfter === "send" ? "What you said is sent once it's written" : "What you said goes in the box to edit and send"} dim={off}>
        <Toggle label="Send as soon as it's written" value={s.voiceAfter === "send"} onChange={(v) => s.update({ voiceAfter: v ? "send" : "box" })} />
      </Row>
      {models ? (
        <>
          {availableModels.map((m) => <SpeechModel key={m} model={models[m]} off={off} includesWhisper={m === "whisperNpu" && models.whisper.status !== "ready"} />)}
          <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 6 }}>{`With ${npu ? "these models" : "these two"}, what you say never leaves the phone. They download on Wi-Fi unless you choose mobile data.`}</Text>
        </>
      ) : null}
    </>
  );
}

/** Settings (SPEC §7, §8): colours, chat, notifications and the watcher, machines, about; every change applies at once. */
export function SettingsScreen() {
  const t = useTheme();
  const top = useTopInset();
  // the prompts are offered only while one of them is missing; checked again whenever harns comes back to the front
  const [granted, setGranted] = useState(true);
  const recheck = useCallback(async () => setGranted(await watchPermissionsGranted()), []);
  useEffect(() => { background(recheck()); const sub = AppState.addEventListener("change", (st) => { if (st === "active") background(recheck()); }); return () => sub.remove(); }, [recheck]);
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
      <Row label="Interface font" hint="Every label, the tree and chat" stacked>
        <Choices label="Interface font" items={UI_FONT_CHOICES} value={s.font} onChange={(v) => set({ font: v })} />
      </Row>
      <Row label="Terminal font" hint="Also code in chats" stacked>
        <Choices label="Terminal font" items={FONT_CHOICES} value={s.terminalFont} onChange={(v) => set({ terminalFont: v })} />
      </Row>
      <Row label="Context bar" hint="The chat's gauge and the tree's bars, as on the desktop" stacked>
        <Choices label="Context bar" items={["fill", "health"] as const} value={s.contextBar} onChange={(v) => set({ contextBar: v })}
          format={(v) => (v === "fill" ? "Context window" : "Health bar")} />
      </Row>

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
        <Pressable onPress={() => background(askWatchPermissions().then(() => setTimeout(() => background(recheck()), 1500)))} accessibilityRole="button" accessibilityLabel="Allow notifications and background">
          <Text style={{ color: t.c.accent, fontSize: 13.5, paddingVertical: 10 }}>Allow notifications and running in the background…</Text>
        </Pressable>
      )}

      <VoiceSettings h={h} />

      {h("Usage")}
      <Row label="Usage under the tree"><Toggle label="Usage under the tree" value={s.usagePlace === "strip"} onChange={(v) => set({ usagePlace: v ? "strip" : "off" })} /></Row>

      {h("Machines")}
      <MachinesSettings />

      {h("About")}
      <View style={{ gap: 4 }} accessibilityLabel="About">
        <Text style={{ color: t.c.foreground, fontSize: 13.5 }}>harns {Constants.expoConfig?.version ?? "0.1.0"}{process.env.EXPO_PUBLIC_COMMIT ? ` (${process.env.EXPO_PUBLIC_COMMIT})` : ""}</Text>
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
  sw: { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  track: { height: 4, borderRadius: 2, marginTop: 8, overflow: "hidden" },
  links: { flexDirection: "row", gap: 18, marginTop: 8 },
  choice: { height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
