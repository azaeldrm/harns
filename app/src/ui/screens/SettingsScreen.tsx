import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, AppState, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { askWatchPermissions, watchPermissionsGranted } from "@/services/watch-permissions";
import { links } from "@/services/links";
import type { ModelId, ModelState } from "harns-voice";
import { MODEL_NAMES, cohereHosted, deleteModel, dictationLine, downloadModel, effectiveEngine, fallbackEngineAfterDelete, gpuSupported, npuSupported, offeredModels, setMobileDataDownloads, sizeLabel, useModelStates } from "@/services/voice";
import { useDictation, useMachines, useSettings } from "@/stores";
import { MODEL_STYLES, STATS_PARTS, modelStyle, partOn } from "@harns/core/model/stats-parts.js";
import { CHAT_FONT_CHOICES, UI_FONT_CHOICES, type Settings, type StatsPartId, type VoiceEngine } from "@/stores/settings";
import { Group, PictureCard, Toggle } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { HoxusSettings } from "@/ui/screens/HoxusSettings";
import { MachinesSettings } from "@/ui/screens/MachinesSettings";
import { MONO_FONTS, UI_FONTS, themeFor, useTheme } from "@/ui/theme";
import { ScrollView, stillTrack } from "@/ui/still";
import { useTopInset } from "@/ui/insets";
import { useColumnPad } from "@/ui/useColumnPad";
import { background } from "@/services/background";

const COLOURS: { key: Settings["colors"]; label: string }[] = [{ key: "harns", label: "harns" }, { key: "mono", label: "Monochrome" }, { key: "lively", label: "Lively" }, { key: "eink", label: "E Ink" }];
export const FONT_CHOICES = ["Geist Mono", "JetBrains Mono"] as const;
export const IDLE_STOP_MIN = [2, 5, 10, 15] as const;
export const MAX_HOURS = [1, 2, 4] as const;

/** One row of a Group: a label (and hint) with its control on the right, or below it when `stacked` (a longer set of choices). */
function Row({ label, hint, children, dim, stacked }: { label: string; hint?: string; children: ReactNode; dim?: boolean; stacked?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.sw, stacked && styles.stacked, { opacity: dim && !t.eink ? 0.4 : 1 }]}>
      <View style={stacked ? { paddingBottom: 8 } : { flex: 1, paddingRight: 12 }}>
        {/* E Ink says a row that does nothing is unavailable, instead of fading it */}
        <Text style={{ color: dim && t.eink ? t.c.dim : t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }}>{label}</Text>
        {hint ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{dim && t.eink ? `${hint} · Unavailable` : hint}</Text> : null}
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
          style={[styles.choice, { borderColor: v === value ? t.c.accent : t.c.border, backgroundColor: v === value ? (t.eink ? t.c.foreground : t.c.selected) : t.c.surface }, t.eink && disabled && styles.dashed]}>
          <Text style={{ color: v === value ? (t.eink ? t.c.background : t.c.foreground) : t.c.idle, fontSize: 12.5 }}>{format(v)}</Text>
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
    // E Ink's is a white page, outlined
    <View style={[styles.pv, name === "eink" && { backgroundColor: c.background, borderWidth: 1, borderColor: c.border }]}>
      {bars.map(([bg, w], i) => <View key={i} style={{ height: 5, borderRadius: 3, width: w, backgroundColor: bg }} />)}
    </View>
  );
}

/**
 * A font setting as the desktop's font cards: each choice with a line set in it, three to a row. `face` gives a
 * choice's font family, `name` what the card is called.
 */
function FontCards<T extends string>({ label, hint, items, value, onChange, face, sample, name = String }: { label: string; hint: string; items: readonly T[]; value: T; onChange: (v: T) => void; face: (v: T) => string; sample: string; name?: (v: T) => string }) {
  const t = useTheme();
  return (
    <Row label={label} hint={hint} stacked>
      <View style={styles.fontCards}>
        {items.map((v) => (
          <PictureCard key={v} selected={v === value} label={name(v)} a11y={`${label} ${name(v)}`} onPress={() => onChange(v)} style={styles.fontCard}>
            <View style={[styles.sample, { backgroundColor: t.c.background }]}>
              <Text numberOfLines={2} style={{ color: t.c.foreground, fontFamily: face(v), fontSize: 12, lineHeight: 16 }}>{sample}</Text>
            </View>
          </PictureCard>
        ))}
      </View>
    </Row>
  );
}

/** One-line status for a speech model in Settings: ready size, progress, or failure. */
export function modelLine(m: ModelState, includesWhisper = false): string {
  const note = includesWhisper && m.model === "whisperNpu" ? " (includes Whisper)" : "";
  const of = `${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}${note}`;
  const dep = m.needs ? MODEL_NAMES[m.needs] : null;
  switch (m.status) {
    case "ready": return `Ready · ${sizeLabel(m.bytes)}`;
    case "needs": return `Not downloaded · ${sizeLabel(m.size)}`;
    case "update": return `New version · needs ${sizeLabel(m.size)}, then about 8 minutes to prepare`;
    case "downloading": return dep ? `Downloading ${dep} ${m.percent}% · ${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}` : `Downloading ${m.percent}% · ${of}`;
    case "preparing": return m.detail ? `Preparing · ${m.detail}` : "Preparing for this phone";
    case "waiting": return `Waiting for Wi-Fi${m.bytes ? ` · ${of}` : ""}`;
    case "paused": return m.detail ? `${m.detail} · ${sizeLabel(m.bytes)}` : `Paused at ${m.percent}% · ${of}`;
    case "failed":
      if (m.problem === "compile") return m.detail ? `Couldn't prepare for this phone: ${m.detail}` : "Couldn't prepare for this phone";
      if (m.problem === "unavailable") {
        if (m.model === "whisperNpu") return "Unavailable: Qualcomm moved or changed the file";
        if (m.model === "cohere2bNpu") return "Unavailable: encoder files aren't hosted yet or changed";
        return `Unavailable${m.bytes ? ` · ${of}` : ""}`;
      }
      return `Download stopped: ${m.problem === "space" ? "not enough space" : m.problem === "connection" ? "no connection" : "the server failed"}${m.bytes ? ` · ${of}` : ""}`;
    default: return `Not downloaded · ${sizeLabel(m.size)}${note}`;
  }
}

/** Honest status line for Whisper's optional NPU encoder when Whisper's main file is already on the phone. */
export function npuPartLine(m: ModelState): string | null {
  const of = `${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}`;
  switch (m.status) {
    case "downloading": return `NPU part downloading ${m.percent}% · ${of}`;
    case "waiting": return `NPU part waiting for Wi-Fi${m.bytes ? ` · ${of}` : ""}`;
    case "paused": return `NPU part paused at ${m.percent}% · ${of}`;
    case "failed":
      if (m.problem === "unavailable") return "NPU part unavailable: Qualcomm moved or changed the file";
      return `NPU part stopped: ${m.problem === "space" ? "not enough space" : m.problem === "connection" ? "no connection" : "the server failed"}${m.bytes ? ` · ${of}` : ""}`;
    default: return null;
  }
}

/** Short chooser warning when the stored speech engine can't run right now; null when it's ready to use. */
export function selectedEngineWarning(engine: VoiceEngine, models: Record<ModelId, ModelState> | null, npu: boolean): string | null {
  const eff = effectiveEngine(engine, npu);
  if (!models) return null;
  const m = models[eff];
  if (m.status === "ready") return null;
  if (eff === "whisperNpu") {
    if (models.whisper.status === "ready") {
      if (m.status === "downloading") return "Whisper NPU part is downloading. Switch to GPU meanwhile.";
      if (m.status === "waiting") return "Whisper NPU part is waiting for Wi-Fi. Use mobile data or switch to GPU.";
      if (m.status === "paused") return "Whisper NPU part is paused. Resume it or switch to GPU.";
      if (m.status === "failed") return "Whisper NPU part couldn't download. Try again or switch to GPU.";
      return "Whisper on NPU isn't downloaded yet. Tap NPU to download or switch to GPU.";
    }
    if (m.status === "downloading") return "Whisper is downloading.";
    if (m.status === "waiting") return "Whisper is waiting for Wi-Fi. Use mobile data or wait for Wi-Fi.";
    if (m.status === "paused") return "Whisper download is paused. Resume it below.";
    if (m.status === "failed") return "Whisper can't run. Try again below.";
    return "Whisper isn't downloaded yet. Download it below.";
  }
  const name = MODEL_NAMES[eff];
  if (m.status === "update") return `${name} needs an update (${sizeLabel(m.size)}). Tap Update below.`;
  if (m.status === "downloading") return `${name} is downloading.`;
  if (m.status === "preparing") return `${name} is preparing for this phone.`;
  if (m.status === "waiting") return `${name} is waiting for Wi-Fi. Use mobile data or wait for Wi-Fi.`;
  if (m.status === "paused") return m.detail ? `${name} isn't prepared for this phone yet. Tap Prepare below.` : `${name} download is paused. Resume it below.`;
  if (m.status === "failed") return m.problem === "compile" ? `${name} couldn't prepare for this phone. Try again below.` : `${name} can't run. Try again below.`;
  return `${name} isn't downloaded yet. Download it below.`;
}
/** The Whisper row names the exact model harns downloads (ModelPin.whisper: whisper-large-v3-turbo). */
const WHISPER_ROW_NAME = "Whisper Large v3 Turbo";

/** Radio mark for a speech engine row: filled accent when active, warning mark if selected but unusable, empty otherwise. */
function Radio({ selected, canRun }: { selected: boolean; canRun: boolean }) {
  const t = useTheme();
  if (selected && canRun) {
    return (
      <View style={[styles.radio, { borderColor: t.c.accent }]}>
        <View style={[styles.radioDot, { backgroundColor: t.c.accent }]} />
      </View>
    );
  }
  if (selected && !canRun) {
    return (
      <View style={[styles.radio, { borderColor: t.c.blocked }]}>
        <Text style={{ color: t.c.blocked, fontSize: 11, fontWeight: "700", lineHeight: 13 }}>!</Text>
      </View>
    );
  }
  return <View style={[styles.radio, { borderColor: canRun ? t.c.idle : t.c.border, opacity: canRun || t.eink ? 1 : 0.45 }, t.eink && !canRun && styles.dashed]} />;
}

/** Merged Whisper row: one model entry with an optional NPU / GPU choice (NPU first, as on Cohere's row) on supported NPU chips. */
function WhisperRow({
  whisper, whisperNpu, npu, gpu, active, off, onSelectEngine, onDeleted,
}: {
  whisper: ModelState;
  whisperNpu: ModelState;
  npu: boolean;
  gpu: boolean;
  active: VoiceEngine;
  off: boolean;
  onSelectEngine: (e: VoiceEngine) => void;
  onDeleted: (deleted: ModelId[]) => void;
}) {
  const t = useTheme();
  const [pickedMode, setPickedMode] = useState<"gpu" | "npu" | null>(null);
  const [wantNpu, setWantNpu] = useState(false);

  const whisperReady = whisper.status === "ready";
  const npuReady = npu && whisperNpu.status === "ready";
  const selected = active === "whisper" || active === "whisperNpu";
  const mode: "gpu" | "npu" = !npu
    ? "gpu"
    : active === "whisperNpu"
      ? "npu"
      : active === "whisper"
        ? (whisperReady ? "gpu" : pickedMode ?? "gpu")
        : pickedMode ?? (npuReady ? "npu" : "gpu");

  useEffect(() => {
    if (wantNpu && npuReady) {
      setWantNpu(false);
      onSelectEngine("whisperNpu");
    }
  }, [wantNpu, npuReady, onSelectEngine]);

  const rowCanRun = active === "whisperNpu" ? npuReady : whisperReady;
  const selectable = whisperReady;
  const npuHasFiles = npu && (npuReady || whisperNpu.status === "needs" || whisperNpu.bytes > 0);
  const npuTransferring = npu && (whisperNpu.status === "downloading" || whisperNpu.status === "waiting" || whisperNpu.status === "paused" || whisperNpu.status === "failed");

  // When Whisper's file isn't ready, determine which transfer state to show on the main row
  const primary: ModelState = !whisperReady && npuTransferring
    ? whisperNpu
    : !whisperReady && npu && mode === "npu" && whisper.status === "absent"
      ? whisperNpu
      : whisper;
  const primaryActive = !whisperReady && (primary.status === "downloading" || primary.status === "waiting" || primary.status === "paused" || (primary.status === "failed" && primary.bytes > 0));
  const storedBytes = (whisperReady ? whisper.bytes : 0) + (npuHasFiles ? whisperNpu.bytes : 0);
  const canDeleteMain = whisperReady || (npu && whisperNpu.status === "needs") || primaryActive;

  const deleteIds = (ids: ModelId[]) => background((async () => {
    for (const id of ids) await deleteModel(id);
    onDeleted(ids);
  })());

  const removeWhisper = () => {
    if (whisperReady || (npu && whisperNpu.status === "needs")) {
      const ids: ModelId[] = npuHasFiles ? ["whisperNpu", "whisper"] : ["whisper"];
      const note = whisperReady && npuHasFiles
        ? `Frees ${sizeLabel(storedBytes)} (Whisper and its NPU encoder). To use it again, download it again.`
        : `Frees ${sizeLabel(storedBytes)}. To use it again, download it again.`;
      Alert.alert("Delete Whisper?", note, [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => { setWantNpu(false); deleteIds(ids); } },
      ]);
      return;
    }
    const ids: ModelId[] = npu && (whisperNpu.bytes > 0 || whisperNpu.status === "downloading" || whisperNpu.status === "waiting")
      ? ["whisperNpu", "whisper"]
      : ["whisper"];
    Alert.alert("Stop downloading Whisper?", `What's downloaded (${sizeLabel(primary.bytes)}) is deleted.`, [
      { text: "Keep downloading", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => { setWantNpu(false); deleteIds(ids); } },
    ]);
  };

  const removeNpuPart = () => {
    Alert.alert("Stop downloading Whisper NPU?", `What's downloaded (${sizeLabel(whisperNpu.bytes)}) is deleted. Whisper on GPU stays.`, [
      { text: "Keep downloading", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => { setWantNpu(false); deleteIds(["whisperNpu"]); } },
    ]);
  };

  const pill = (label: string, a11y: string, onPress: () => void, emphasize = false) => (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={4}
      style={[styles.pill, { borderColor: emphasize ? t.c.accent : t.c.border, backgroundColor: emphasize ? t.c.selected : t.c.raised }, t.eink && { backgroundColor: t.c.background, borderWidth: emphasize ? 2 : 1, borderStyle: off ? "dashed" : "solid" }]}>
      <Text style={{ color: emphasize ? t.c.foreground : t.c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );

  const selectRow = () => {
    if (!selectable) return;
    onSelectEngine(mode === "npu" && npuReady ? "whisperNpu" : "whisper");
  };

  const downloadTarget: ModelId = npu && (mode === "npu" || primary.model === "whisperNpu") ? "whisperNpu" : "whisper";
  const downloadSize = !whisperReady && npu && whisperNpu.status === "needs"
    ? whisperNpu.size
    : primary.size;
  const readyLabel = `Ready · ${sizeLabel(whisper.bytes + (npuReady ? whisperNpu.bytes : 0))}`;
  const mainLine = modelLine(primary, false);
  const showMainBar = !whisperReady && (primary.status === "downloading" || primary.status === "paused" || (primary.status === "waiting" && primary.bytes > 0));
  const showMainFooter = !whisperReady && (primary.status !== "absent" && primary.status !== "needs" || selected);
  const mainWarn = primary.status === "failed" || (selected && !rowCanRun);
  const mainFooterText = primary.status === "absent" || primary.status === "needs"
    ? "Can't run until downloaded"
    : selected && !rowCanRun ? `Can't run · ${mainLine}` : mainLine;

  const npuSub = whisperReady && npu ? npuPartLine(whisperNpu) : null;
  const npuSubBar = whisperReady && npu && (whisperNpu.status === "downloading" || whisperNpu.status === "paused" || (whisperNpu.status === "waiting" && whisperNpu.bytes > 0));
  const npuSubWarn = whisperNpu.status === "failed" || (active === "whisperNpu" && !npuReady);
  const npuCancelable = whisperNpu.status === "downloading" || whisperNpu.status === "waiting" || whisperNpu.status === "paused" || (whisperNpu.status === "failed" && whisperNpu.bytes > 0);

  return (
    <View
      style={[styles.modelRow, selected && rowCanRun && { backgroundColor: t.c.selected }]}
      accessibilityLabel="Whisper model"
    >
      <View style={styles.modelTop}>
        <Pressable
          style={styles.modelSelect}
          disabled={off || !selectable}
          onPress={selectRow}
          onLongPress={whisperReady ? removeWhisper : undefined}
          accessibilityRole="radio"
          accessibilityState={{ selected: selected && rowCanRun, disabled: off || !selectable }}
          accessibilityLabel="Speech to text Whisper"
        >
          <Radio selected={selected} canRun={rowCanRun} />
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: selected && rowCanRun ? t.font.uiMedium : t.font.ui }}>{WHISPER_ROW_NAME}</Text>
        </Pressable>
        <View style={styles.modelRight}>
          {canDeleteMain ? (
            <Pressable onPress={removeWhisper} disabled={off} accessibilityRole="button"
              accessibilityLabel={whisperReady || (npu && whisperNpu.status === "needs") ? "Delete Whisper" : "Cancel download Whisper"} hitSlop={8} style={styles.iconBtn}>
              <Icon name="x" size={14} color={t.c.idle} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.modelBody}>
        <Pressable style={styles.stateSlot} accessible={false} disabled={off || !selectable} onPress={selectRow} onLongPress={whisperReady ? removeWhisper : undefined}>
          {whisperReady ? (
            <Text style={{ color: selected && rowCanRun ? t.c.accent : t.c.idle, fontSize: 12 }} accessibilityLabel="Whisper state">{readyLabel}</Text>
          ) : null}
          {!whisperReady && (primary.status === "absent" || primary.status === "needs") ? pill(`Download · ${sizeLabel(downloadSize)}`, "Download Whisper", () => downloadModel(downloadTarget), selected) : null}
          {!whisperReady && primary.status === "paused" ? pill("Resume", "Resume Whisper", () => downloadModel(downloadTarget), selected) : null}
          {!whisperReady && primary.status === "waiting" ? pill("Mobile data", "Use mobile data Whisper", () => downloadModel(downloadTarget, true), selected) : null}
          {!whisperReady && primary.status === "failed" ? pill(
            primary.problem === "unavailable" ? "Check again" : "Try again",
            `${primary.problem === "unavailable" ? "Check again" : "Try again"} Whisper`,
            () => downloadModel(downloadTarget),
            selected,
          ) : null}
        </Pressable>
        {showMainFooter ? (
          <View style={styles.modelFooter}>
            <Text style={{ color: mainWarn ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel="Whisper state">{mainFooterText}</Text>
            {showMainBar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }, stillTrack(t)]}>
                <View style={{ width: `${primary.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
        {npu ? (
          <View style={styles.modeRow} accessibilityLabel="Whisper run mode">
            <Pressable
              disabled={off}
              onPress={() => {
                setPickedMode("npu");
                if (npuReady) onSelectEngine("whisperNpu");
                else if (whisperReady) { setWantNpu(true); downloadModel("whisperNpu", false); }
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: mode === "npu", disabled: off }}
              accessibilityLabel="Whisper on NPU"
              style={[styles.modeChoice, { borderColor: mode === "npu" ? t.c.accent : t.c.border, backgroundColor: mode === "npu" ? (t.eink ? t.c.foreground : t.c.selected) : t.c.surface }]}
            >
              <Text style={{ color: mode === "npu" ? (t.eink ? t.c.background : t.c.foreground) : t.c.idle, fontSize: 12 }}>
                {whisperReady && whisperNpu.status === "absent" ? `NPU · +${sizeLabel(whisperNpu.size)}` : "NPU"}
              </Text>
            </Pressable>
            <Pressable
              disabled={off}
              onPress={() => { setPickedMode("gpu"); setWantNpu(false); if (whisperReady) onSelectEngine("whisper"); }}
              accessibilityRole="radio"
              accessibilityState={{ selected: mode === "gpu", disabled: off }}
              accessibilityLabel="Whisper on GPU"
              style={[styles.modeChoice, { borderColor: mode === "gpu" ? t.c.accent : t.c.border, backgroundColor: mode === "gpu" ? (t.eink ? t.c.foreground : t.c.selected) : t.c.surface }]}
            >
              <Text style={{ color: mode === "gpu" ? (t.eink ? t.c.background : t.c.foreground) : t.c.idle, fontSize: 12 }}>GPU</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.modeRow} accessibilityLabel="Whisper run mode">
            <View accessible accessibilityRole="radio" accessibilityState={{ selected: true, disabled: true }} accessibilityLabel={gpu ? "Whisper on GPU" : "Whisper on CPU"}
              style={[styles.modeChoice, { borderColor: t.c.accent, backgroundColor: t.eink ? t.c.foreground : t.c.selected }]}>
              <Text style={{ color: t.eink ? t.c.background : t.c.foreground, fontSize: 12 }}>{gpu ? "GPU" : "CPU"}</Text>
            </View>
          </View>
        )}
        {npuSub ? (
          <View style={styles.npuSub}>
            <View style={styles.npuSubTop}>
              <Text style={{ flex: 1, minWidth: 0, color: npuSubWarn ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel="Whisper NPU state">{npuSub}</Text>
              <View style={styles.modelRight}>
                {whisperNpu.status === "paused" ? pill("Resume", "Resume Whisper on NPU", () => { setWantNpu(true); downloadModel("whisperNpu", false); }, active === "whisperNpu") : null}
                {whisperNpu.status === "waiting" ? pill("Mobile data", "Use mobile data Whisper on NPU", () => { setWantNpu(true); downloadModel("whisperNpu", true); }, active === "whisperNpu") : null}
                {whisperNpu.status === "failed" ? pill(
                  whisperNpu.problem === "unavailable" ? "Check again" : "Try again",
                  `${whisperNpu.problem === "unavailable" ? "Check again" : "Try again"} Whisper on NPU`,
                  () => { setWantNpu(true); downloadModel("whisperNpu", false); },
                  active === "whisperNpu",
                ) : null}
                {npuCancelable ? (
                  <Pressable onPress={removeNpuPart} disabled={off} accessibilityRole="button" accessibilityLabel="Cancel download Whisper on NPU" hitSlop={8} style={styles.iconBtn}>
                    <Icon name="x" size={14} color={t.c.idle} />
                  </Pressable>
                ) : null}
              </View>
            </View>
            {npuSubBar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }, stillTrack(t)]}>
                <View style={{ width: `${whisperNpu.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A speech model's row when it runs one way here: radio, state, download/delete controls, and where it runs. Whisper
 * Small and Cohere Nano run on the CPU. Cohere Transcribe 2.0 runs on the NPU (there is no GPU path for it), is a large
 * download that is then prepared for the phone, and so says more about where it stands. */
function ModelRow({ model, active, off, onSelect, onDeleted }: {
  model: ModelState;
  active: VoiceEngine;
  off: boolean;
  onSelect: (m: ModelId) => void;
  onDeleted: (deleted: ModelId[]) => void;
}) {
  const t = useTheme();
  const name = MODEL_NAMES[model.model];
  const npuRow = model.model === "cohere2bNpu";
  const title = npuRow ? "Cohere Transcribe 2.0" : name;
  const runsOn = npuRow ? "NPU" : "CPU";
  const ready = model.status === "ready";
  const selected = active === model.model;
  const preparing = model.status === "preparing";
  // downloaded but not usable: not prepared for this phone, or a newer version to fetch
  const unprepared = model.status === "paused" && Boolean(model.detail);
  const compileFailed = model.status === "failed" && model.problem === "compile";
  const stored = ready || unprepared || compileFailed || model.status === "update";
  const transferring = model.status === "downloading" || model.status === "waiting" || (model.status === "paused" && !unprepared) || (model.status === "failed" && !compileFailed && model.bytes > 0);
  const [want, setWant] = useState(false);

  useEffect(() => {
    if (want && ready) {
      setWant(false);
      onSelect(model.model);
    }
  }, [want, ready, onSelect, model.model]);

  const download = (mobileData = false) => { setWant(true); downloadModel(model.model, mobileData); };
  const remove = () => Alert.alert(
    stored ? `Delete ${name}?` : preparing ? `Stop preparing ${name}?` : `Stop downloading ${name}?`,
    stored ? `Frees ${sizeLabel(model.bytes)}${npuRow ? " (including cached NPU binaries)" : ""}. To use it again, download it again.`
      : preparing ? `This also deletes the downloaded files (${sizeLabel(model.bytes)}).` : `What's downloaded (${sizeLabel(model.bytes)}) is deleted.`,
    [
      { text: preparing ? "Keep preparing" : "Cancel", style: "cancel" },
      { text: stored ? "Delete" : preparing ? "Stop and delete" : "Stop", style: "destructive", onPress: () => background((async () => {
        await deleteModel(model.model);
        onDeleted([model.model]);
      })()) },
    ],
  );

  const pill = (label: string, a11y: string, onPress: () => void, emphasize = false) => (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={4}
      style={[styles.pill, { borderColor: emphasize ? t.c.accent : t.c.border, backgroundColor: emphasize ? t.c.selected : t.c.raised }, t.eink && { backgroundColor: t.c.background, borderWidth: emphasize ? 2 : 1 }]}>
      <Text style={{ color: emphasize ? t.c.foreground : t.c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );

  const state = () => {
    if (ready) return <Text style={{ color: selected ? t.c.accent : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} ready`}>{modelLine(model)}</Text>;
    if (model.status === "downloading") return <Text style={{ color: t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{modelLine(model)}</Text>;
    if (preparing) return <Text style={{ color: t.c.accent, fontSize: 12 }} accessibilityLabel={`${name} prepare badge`}>Preparing</Text>;
    if (model.status === "update") return pill(`Update · ${sizeLabel(model.size)}`, `Update ${name}`, () => download(false), selected);
    if (model.status === "waiting") return pill("Mobile data", `Use mobile data ${name}`, () => download(true), selected);
    if (model.status === "paused") return pill(unprepared ? "Prepare" : "Resume", `${unprepared ? "Prepare" : "Resume"} ${name}`, () => download(false), selected);
    if (model.status === "failed") return pill(model.problem === "unavailable" ? "Check again" : "Try again", `${model.problem === "unavailable" ? "Check again" : "Try again"} ${name}`, () => download(false), selected);
    return pill(`Download · ${sizeLabel(model.size)}`, `Download ${name}`, () => download(false), selected);
  };

  // why it isn't ready: said for the chosen model, and for the NPU's whenever its pill alone doesn't say it
  const line = preparing && model.percent > 0 ? `${modelLine(model)} · ${model.percent}%` : modelLine(model);
  const why = ready ? null
    : selected && model.status !== "update" ? `Can't run · ${line}`
      : npuRow && model.status !== "absent" && model.status !== "downloading" ? line : null;
  const bar = npuRow && (model.status === "downloading" || preparing || (model.status === "paused" && !unprepared) || (model.status === "waiting" && model.bytes > 0));

  return (
    <View style={[styles.modelRow, selected && ready && { backgroundColor: t.c.selected }]} accessibilityLabel={`${name} model`}>
      <View style={styles.modelTop}>
        <Pressable style={styles.modelSelect} disabled={off || !ready} onPress={() => onSelect(model.model)} onLongPress={ready ? remove : undefined}
          accessibilityRole="radio" accessibilityState={{ selected: selected && ready, disabled: off || !ready }} accessibilityLabel={`Speech to text ${name}`}>
          <Radio selected={selected} canRun={ready} />
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: selected && ready ? t.font.uiMedium : t.font.ui }}>{title}</Text>
        </Pressable>
        <View style={styles.modelRight}>
          {stored || preparing || transferring ? (
            <Pressable onPress={remove} disabled={off} accessibilityRole="button" accessibilityLabel={stored ? `Delete ${name}` : preparing ? `Cancel ${name}` : `Cancel download ${name}`} hitSlop={8} style={styles.iconBtn}>
              <Icon name="x" size={14} color={t.c.idle} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.modelBody}>
        <View style={styles.stateSlot}>{state()}</View>
        <View style={styles.modeRow} accessibilityLabel={`${name} run mode`}>
          <View accessible accessibilityLabel={`${title} on ${runsOn}`} style={[styles.modeChoice, { borderColor: t.c.accent, backgroundColor: t.eink ? t.c.foreground : t.c.selected }]}>
            <Text style={{ color: t.eink ? t.c.background : t.c.foreground, fontSize: 12 }}>{runsOn}</Text>
          </View>
        </View>
        {why || bar ? (
          <View style={styles.modelFooter}>
            {why ? <Text style={{ color: selected || model.status === "failed" ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{why}</Text> : null}
            {bar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }, stillTrack(t)]}>
                <View style={{ width: `${model.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Settings › Voice input & Speech to text: mic toggles above, then the on-phone speech models. */
function VoiceSettings() {
  const t = useTheme();
  const s = useSettings();
  const models = useModelStates();
  const npu = npuSupported();
  const gpu = gpuSupported();
  const availableModels = offeredModels(npu);
  // the rows under Whisper's: the NPU's model, then the CPU's
  const rows = (["cohere2bNpu", "whisperSmall", "nano"] as const).filter((m) => availableModels.includes(m));
  const last = useDictation((d) => d.last);
  const off = !s.voiceInput;
  const active = effectiveEngine(s.voiceEngine, npu);
  const warning = !off ? selectedEngineWarning(s.voiceEngine, models, npu) : null;
  const onSelectWhisper = useCallback((e: VoiceEngine) => s.update({ voiceEngine: e }), [s]);
  const onDeleted = (deleted: ModelId[]) => {
    if (!models || !deleted.includes(active)) return;
    const next = fallbackEngineAfterDelete(deleted, models, availableModels);
    if (next) s.update({ voiceEngine: next });
  };
  return (
    <>
      <Group title="Voice input">
        <Row label="Mic in the chat" hint="Speak into the box"><Toggle label="Mic in the chat" value={s.voiceInput} onChange={(v) => s.update({ voiceInput: v })} /></Row>
        <Row label="Send as soon as it's written" hint={s.voiceAfter === "send" ? "What you said is sent once it's written" : "What you said goes in the box to edit and send"} dim={off}>
          <Toggle label="Send as soon as it's written" value={s.voiceAfter === "send"} onChange={(v) => s.update({ voiceAfter: v ? "send" : "box" })} />
        </Row>
      </Group>

      {models ? (
        <Group
          title="Speech to text"
          label="Speech to text"
          dim={off}
          above={warning ? (
            <View style={[styles.warnBox, { backgroundColor: t.c.surface, borderColor: t.c.blocked }]}>
              <Text style={{ color: t.c.blocked, fontSize: 12 }} accessibilityLabel="Speech to text warning">{warning}</Text>
            </View>
          ) : null}
          below={
            <View style={styles.footnote}>
              {last && (last.model !== "cohere2bNpu" || cohereHosted()) ? <Text style={{ color: t.c.idle, fontSize: 12, marginTop: 8 }} accessibilityLabel="Last dictation">{`Last dictation: ${dictationLine(last)}`}</Text> : null}
              <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 6 }}>
                What you say stays on this phone. Models download on Wi-Fi unless mobile data is on.
              </Text>
            </View>
          }
        >
          <WhisperRow
            whisper={models.whisper}
            whisperNpu={models.whisperNpu}
            npu={npu}
            gpu={gpu}
            active={active}
            off={off}
            onSelectEngine={onSelectWhisper}
            onDeleted={onDeleted}
          />
          {rows.map((m) => (
            <ModelRow
              key={m}
              model={models[m]}
              active={active}
              off={off}
              onSelect={onSelectWhisper}
              onDeleted={onDeleted}
            />
          ))}
          <Row label="Download on mobile data" hint="Download and update models without Wi-Fi">
            <Toggle
              label="Download on mobile data"
              value={s.voiceMobileData}
              onChange={(v) => {
                s.update({ voiceMobileData: v });
                setMobileDataDownloads(v);
              }}
            />
          </Row>
        </Group>
      ) : null}
    </>
  );
}

/**
 * Settings (SPEC §7, §8), in the order and the words of the desktop's: General, Tree (its Sidebar), Stats and Chat,
 * then the phone's own Notifications, Voice assistant, Machines and About; the one move is Chat font, which sits with
 * the other fonts in General. Each section's rows are in Groups. Every change applies at once.
 */
export function SettingsScreen() {
  const t = useTheme();
  const top = useTopInset();
  const pad = useColumnPad();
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
  const section = (text: string) => <Text accessibilityRole="header" style={[styles.section, { color: t.c.foreground }]}>{text}</Text>;
  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={[styles.body, { paddingHorizontal: pad }]} accessibilityLabel="Settings">
      <Text style={[styles.title, { color: t.c.foreground, fontWeight: "600" }]}>Settings</Text>

      {section("General")}
      <Group title="Colours">
        <View style={styles.cards}>
          {COLOURS.map((c) => (
            <PictureCard key={c.key} selected={s.colors === c.key} label={c.label} onPress={() => set({ colors: c.key })} style={styles.card}>
              <ColourPreview name={c.key} />
            </PictureCard>
          ))}
        </View>
        {s.colors === "eink" ? <Text style={[styles.einkHint, { color: t.c.idle }]}>E Ink: black on white, and nothing moves.</Text> : null}
      </Group>
      <Group title="Fonts">
        <FontCards label="App font" hint="Every label, the tree and headers: all but a chat under its header" items={UI_FONT_CHOICES} value={s.appFont}
          onChange={(v) => set({ appFont: v })} face={(v) => UI_FONTS[v].ui} sample="Readable at a glance." />
        <FontCards label="Chat font" hint="Everything under a chat's header. Default: the app font" items={CHAT_FONT_CHOICES} value={s.chatFont}
          onChange={(v) => set({ chatFont: v })} face={(v) => UI_FONTS[v === "default" ? s.appFont : v].ui} sample="Readable at a glance." name={(v) => (v === "default" ? "Default" : v)} />
        <FontCards label="Terminal font" hint="Also code in chats" items={FONT_CHOICES} value={s.terminalFont}
          onChange={(v) => set({ terminalFont: v })} face={(v) => MONO_FONTS[v]} sample="$ git status" />
      </Group>

      {section("Tree")}
      <Group>
        <Row label="Context bar" hint="The tree's bars and the chat's gauge" stacked>
          <Choices label="Context bar" items={["fill", "health"] as const} value={s.contextBar} onChange={(v) => set({ contextBar: v })}
            format={(v) => (v === "fill" ? "Fill" : "Health bar")} />
        </Row>
      </Group>

      {section("Stats")}
      <Group>
        {STATS_PARTS.flatMap((part) => {
          const id = part.id as StatsPartId;
          const on = partOn(part, s.statsParts[id]);
          const hint = ("touch" in part && part.touch) ? part.touch : part.about;
          const styleId = modelStyle(s.modelsStyle);
          const styleAbout = MODEL_STYLES.find((st) => st.id === styleId)?.about ?? MODEL_STYLES[0].about;
          return [
            <Row key={part.id} label={part.label} hint={hint}>
              <Toggle label={part.label} value={on} onChange={(v) => set({ statsParts: { ...s.statsParts, [id]: v } })} />
            </Row>,
            ...(part.id === "models"
              ? [
                  <Row key="models-style" label="Models style" hint={styleAbout} dim={!on} stacked>
                    <Choices
                      label="Models style"
                      items={MODEL_STYLES.map((st) => st.id)}
                      value={styleId}
                      onChange={(v) => set({ modelsStyle: v })}
                      format={(choice) => MODEL_STYLES.find((st) => st.id === choice)?.name ?? choice}
                      disabled={!on}
                    />
                  </Row>,
                ]
              : []),
          ];
        })}
      </Group>

      {section("Chat")}
      <Group>
        <Row label="Open agents as a chat" hint="Else their terminal"><Toggle label="Open agents as a chat" value={s.openAsChat} onChange={(v) => set({ openAsChat: v })} /></Row>
        <Row label="New sessions" hint="For agents harns can read" dim={!s.openAsChat}>
          <Choices label="New sessions" items={["chat", "terminal"] as const} value={s.defaultView} onChange={(v) => set({ defaultView: v })} format={(v) => (v === "chat" ? "Chat" : "Terminal")} disabled={!s.openAsChat} />
        </Row>
      </Group>
      <VoiceSettings />

      {section("Notifications")}
      <Group>
        <Row label="When an agent needs you" hint="Questions and permission prompts"><Toggle label="When an agent needs you" value={s.notifyNeedsYou} onChange={(v) => set({ notifyNeedsYou: v })} /></Row>
        <Row label="When an agent finishes"><Toggle label="When an agent finishes" value={s.notifyDone} onChange={(v) => set({ notifyDone: v })} /></Row>
        <Row label="Stop watching after idle" hint="In the background, once every agent is idle" stacked>
          <Choices label="Stop watching after" items={IDLE_STOP_MIN} value={s.watchIdleStopMin as (typeof IDLE_STOP_MIN)[number]} onChange={(v) => set({ watchIdleStopMin: v })} format={(v) => `${v}m`} />
        </Row>
        <Row label="Watch at most">
          <Choices label="Watch at most" items={MAX_HOURS} value={s.watchMaxHours as (typeof MAX_HOURS)[number]} onChange={(v) => set({ watchMaxHours: v })} format={(v) => `${v}h`} />
        </Row>
        {!granted && (
          <Pressable onPress={() => background(askWatchPermissions().then(() => setTimeout(() => background(recheck()), 1500)))} accessibilityRole="button" accessibilityLabel="Allow notifications and background">
            <Text style={{ color: t.c.accent, fontSize: 13.5, paddingHorizontal: 12, paddingVertical: 14, textDecorationLine: t.eink ? "underline" : "none" }}>Allow notifications and running in the background…</Text>
          </Pressable>
        )}
      </Group>

      {section("Voice assistant")}
      <HoxusSettings />

      {section("Machines")}
      <MachinesSettings />

      {section("About")}
      <Group label="About">
        <View style={styles.about}>
          <Text style={{ color: t.c.foreground, fontSize: 13.5 }}>harns {Constants.expoConfig?.version ?? "0.1.0"}{process.env.EXPO_PUBLIC_COMMIT ? ` (${process.env.EXPO_PUBLIC_COMMIT})` : ""}</Text>
          <Text style={{ color: t.c.idle, fontSize: 12.5 }}>Expo SDK {Constants.expoConfig?.sdkVersion ?? "?"}</Text>
          {machines.map((m) => <Text key={m.id} style={{ color: t.c.idle, fontSize: 12.5 }} accessibilityLabel={`hc on ${m.name}`}>{m.name}: hc {versions[m.id] ?? "—"}</Text>)}
        </View>
      </Group>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingTop: 22, paddingBottom: 40 },
  title: { fontSize: 24, marginBottom: 2 },
  // clearly above a Group's 14 px title
  section: { marginTop: 32, fontSize: 19, fontWeight: "600", paddingHorizontal: 4 },
  // two to a row: four don't fit across a phone ("Monochrome" would wrap)
  cards: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12 },
  card: { flexBasis: "45%", flexGrow: 1 },
  einkHint: { fontSize: 12, paddingHorizontal: 12, paddingVertical: 10 },
  // into the row's padding and with thin cards: three to a row have to hold "JetBrains Mono" inside a Group on a 360 dp phone
  fontCards: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2, marginHorizontal: -4 },
  // three to a row, and the same size on a shorter last row
  fontCard: { flexBasis: "30%", flexGrow: 1, maxWidth: "32%", padding: 4 },
  sample: { height: 44, borderRadius: 8, paddingHorizontal: 4, justifyContent: "center", overflow: "hidden" },
  pv: { height: 74, borderRadius: 8, backgroundColor: "#080a0b", padding: 7, gap: 5, overflow: "hidden" },
  sw: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 12 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  dashed: { borderStyle: "dashed" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  track: { height: 3, borderRadius: 2, marginTop: 6, overflow: "hidden" },
  choice: { height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  warnBox: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  modelRow: { paddingHorizontal: 12, paddingVertical: 12 },
  modelTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  modelSelect: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 },
  modelRight: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  modelBody: { paddingLeft: 29, marginTop: 2 },
  stateSlot: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start" },
  modelFooter: { marginTop: 4 },
  modeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 7 },
  modeChoice: { height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  npuSub: { marginTop: 6 },
  npuSubTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  footnote: { paddingHorizontal: 4 },
  about: { gap: 4, paddingHorizontal: 12, paddingVertical: 12 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  radioDot: { width: 9, height: 9, borderRadius: 5 },
  pill: { height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
