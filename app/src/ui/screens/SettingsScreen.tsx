import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { askWatchPermissions, watchPermissionsGranted } from "@/services/watch-permissions";
import { links } from "@/services/links";
import type { ModelId, ModelState } from "harns-voice";
import { MODELS, MODEL_NAMES, canDictate, deleteModel, dependentsUsing, dictationLine, downloadModel, effectiveEngine, engineCanRun, fallbackEngineAfterDelete, npuSupported, setMobileDataDownloads, sizeLabel, useModelStates } from "@/services/voice";
import { useDictation, useMachines, useSettings } from "@/stores";
import { UI_FONT_CHOICES, type Settings, type VoiceEngine } from "@/stores/settings";
import { PictureCard, Toggle } from "@/ui/components";
import { Icon } from "@/ui/Icon";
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

/** One-line status for a speech model in Settings: ready size, progress, or failure. */
export function modelLine(m: ModelState, includesWhisper = false): string {
  const note = includesWhisper && m.model === "whisperNpu" ? " (includes Whisper)" : "";
  const of = `${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}${note}`;
  const dep = m.needs ? MODEL_NAMES[m.needs] : null;
  switch (m.status) {
    case "ready": return `Ready · ${sizeLabel(m.bytes)}`;
    case "needs": return `Not downloaded · ${sizeLabel(m.size)}`;
    case "downloading": return dep ? `Downloading ${dep} ${m.percent}% · ${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}` : `Downloading ${m.percent}% · ${of}`;
    case "waiting": return `Waiting for Wi-Fi${m.bytes ? ` · ${of}` : ""}`;
    case "paused": return `Paused at ${m.percent}% · ${of}`;
    case "failed":
      if (m.problem === "unavailable") return m.model === "whisperNpu" ? "Unavailable: Qualcomm moved or changed the file" : `Unavailable${m.bytes ? ` · ${of}` : ""}`;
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
export function selectedEngineWarning(engine: VoiceEngine, models: Record<ModelId, ModelState> | null, hex: boolean, npu: boolean): string | null {
  const eff = effectiveEngine(engine, npu);
  if (eff === "hex") return hex ? null : "Hex isn't answering speech requests. Turn it on in Hex or download a model.";
  if (!models) return null;
  const m = models[eff];
  if (m.status === "ready") return null;
  if (eff === "whisperNpu") {
    if (models.whisper.status === "ready") {
      if (m.status === "downloading") return "Whisper NPU part is downloading. Switch to GPU or choose another meanwhile.";
      if (m.status === "waiting") return "Whisper NPU part is waiting for Wi-Fi. Use mobile data or switch to GPU.";
      if (m.status === "paused") return "Whisper NPU part is paused. Resume it or switch to GPU.";
      if (m.status === "failed") return "Whisper NPU part couldn't download. Try again or switch to GPU.";
      return "Whisper on NPU isn't downloaded yet. Tap NPU (faster) to download or switch to GPU.";
    }
    if (m.status === "downloading") return "Whisper is downloading. Choose another meanwhile.";
    if (m.status === "waiting") return "Whisper is waiting for Wi-Fi. Use mobile data or choose another.";
    if (m.status === "paused") return "Whisper download is paused. Resume it or choose another.";
    if (m.status === "failed") return "Whisper can't run. Try again or choose another.";
    return "Whisper isn't downloaded yet. Download a model below or choose Hex.";
  }
  const name = MODEL_NAMES[eff];
  if (m.status === "downloading") return `${name} is downloading. Choose another meanwhile.`;
  if (m.status === "waiting") return `${name} is waiting for Wi-Fi. Use mobile data or choose another.`;
  if (m.status === "paused") return `${name} download is paused. Resume it or choose another.`;
  if (m.status === "failed") return `${name} can't run. Try again or choose another.`;
  return `${name} isn't downloaded yet. Download a model below or choose Hex.`;
}

/** One-line summary for each speech model (measured on an S24 Ultra). */
const MODEL_HINTS: Record<ModelId, string> = {
  whisper: "Slower · listens for chat names",
  nano: "Faster · fixes spelling of names",
  whisperNpu: "Fastest · listens for chat names",
};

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
  return <View style={[styles.radio, { borderColor: canRun ? t.c.idle : t.c.border, opacity: canRun ? 1 : 0.45 }]} />;
}

/** Merged Whisper row: one model entry with an optional GPU / NPU (faster) toggle on supported NPU chips. */
function WhisperRow({
  whisper, whisperNpu, npu, active, off, onSelectEngine, onDeleted,
}: {
  whisper: ModelState;
  whisperNpu: ModelState;
  npu: boolean;
  active: VoiceEngine;
  off: boolean;
  onSelectEngine: (e: "whisper" | "whisperNpu") => void;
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
      style={[styles.pill, { borderColor: emphasize ? t.c.accent : t.c.border, backgroundColor: emphasize ? t.c.selected : t.c.raised }]}>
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
  const hint = mode === "npu" ? MODEL_HINTS.whisperNpu : MODEL_HINTS.whisper;

  return (
    <View
      style={[
        styles.modelRow,
        { borderBottomWidth: 1, borderBottomColor: t.c.lineSoft },
        selected && rowCanRun && { backgroundColor: t.c.selected },
      ]}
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
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: selected && rowCanRun ? t.font.uiMedium : t.font.ui }}>Whisper</Text>
        </Pressable>
        <View style={styles.modelRight}>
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
          {!whisperReady && primary.status === "downloading" ? <Text style={{ color: t.c.accent, fontSize: 12 }}>{`${primary.percent}%`}</Text> : null}
          {canDeleteMain ? (
            <Pressable onPress={removeWhisper} disabled={off} accessibilityRole="button"
              accessibilityLabel={whisperReady || (npu && whisperNpu.status === "needs") ? "Delete Whisper" : "Cancel download Whisper"} hitSlop={8} style={styles.iconBtn}>
              <Icon name="x" size={14} color={t.c.idle} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.modelBody}>
        <Pressable accessible={false} disabled={off || !selectable} onPress={selectRow} onLongPress={whisperReady ? removeWhisper : undefined}>
          <Text style={{ color: t.c.idle, fontSize: 12 }}>{hint}</Text>
        </Pressable>
        {npu ? (
          <View style={styles.modeRow} accessibilityLabel="Whisper run mode">
            <Pressable
              disabled={off}
              onPress={() => { setPickedMode("gpu"); setWantNpu(false); if (whisperReady) onSelectEngine("whisper"); }}
              accessibilityRole="radio"
              accessibilityState={{ selected: mode === "gpu", disabled: off }}
              accessibilityLabel="Whisper on GPU"
              style={[styles.modeChoice, { borderColor: mode === "gpu" ? t.c.accent : t.c.border, backgroundColor: mode === "gpu" ? t.c.selected : t.c.surface }]}
            >
              <Text style={{ color: mode === "gpu" ? t.c.foreground : t.c.idle, fontSize: 12 }}>GPU</Text>
            </Pressable>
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
              style={[styles.modeChoice, { borderColor: mode === "npu" ? t.c.accent : t.c.border, backgroundColor: mode === "npu" ? t.c.selected : t.c.surface }]}
            >
              <Text style={{ color: mode === "npu" ? t.c.foreground : t.c.idle, fontSize: 12 }}>
                {whisperReady && whisperNpu.status === "absent" ? `NPU (faster) · +${sizeLabel(whisperNpu.size)}` : "NPU (faster)"}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {showMainFooter ? (
          <View style={styles.modelFooter}>
            <Text style={{ color: mainWarn ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel="Whisper state">{mainFooterText}</Text>
            {showMainBar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }]}>
                <View style={{ width: `${primary.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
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
              <View style={[styles.track, { backgroundColor: t.c.hover }]}>
                <View style={{ width: `${whisperNpu.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** One non-Whisper speech model row inside the unified Speech to text list: chooser radio + state + download/delete controls. */
function SpeechModelRow({
  model, selected, off, last, dependents, models, onSelect, onDeleted,
}: {
  model: ModelState;
  selected: boolean;
  off: boolean;
  last?: boolean;
  dependents: ModelId[];
  models: Record<ModelId, ModelState>;
  onSelect: () => void;
  onDeleted: (deleted: ModelId[]) => void;
}) {
  const t = useTheme();
  const name = MODEL_NAMES[model.model];
  const canRun = model.status === "ready";
  const isStoredFiles = model.status === "ready";
  const hasCancel = model.status === "downloading" || model.status === "waiting" || model.status === "paused" || (model.status === "failed" && model.bytes > 0);
  const canDelete = isStoredFiles || hasCancel;

  const deleteModels = (ids: ModelId[]) => background((async () => {
    for (const id of ids) await deleteModel(id);
    onDeleted(ids);
  })());

  const remove = () => {
    if (model.status === "ready" && dependents.length > 0) {
      const depNames = dependents.map((d) => MODEL_NAMES[d]).join(", ");
      const totalBytes = model.bytes + dependents.reduce((sum, d) => sum + models[d].bytes, 0);
      Alert.alert(
        `Delete ${name}?`,
        `${depNames} ${dependents.length === 1 ? "uses" : "use"} these files too. Deleting ${dependents.length === 1 ? "both" : "all"} frees ${sizeLabel(totalBytes)}.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: dependents.length === 1 ? "Delete both" : "Delete all", style: "destructive", onPress: () => deleteModels([...dependents, model.model]) },
        ],
      );
      return;
    }
    if (isStoredFiles) {
      Alert.alert(`Delete ${name}?`, `Frees ${sizeLabel(model.bytes)}. To use it again, download it again.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteModels([model.model]) },
      ]);
      return;
    }
    Alert.alert(`Stop downloading ${name}?`, `What's downloaded (${sizeLabel(model.bytes)}) is deleted.`, [
      { text: "Keep downloading", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => deleteModels([model.model]) },
    ]);
  };

  const pill = (label: string, a11y: string, onPress: () => void, emphasize = false) => (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={4}
      style={[styles.pill, { borderColor: emphasize ? t.c.accent : t.c.border, backgroundColor: emphasize ? t.c.selected : t.c.raised }]}>
      <Text style={{ color: emphasize ? t.c.foreground : t.c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );

  const trailing = canDelete ? (
    <Pressable onPress={remove} disabled={off} accessibilityRole="button"
      accessibilityLabel={isStoredFiles ? `Delete ${name}` : `Cancel download ${name}`} hitSlop={8} style={styles.iconBtn}>
      <Icon name="x" size={14} color={t.c.idle} />
    </Pressable>
  ) : null;

  const line = modelLine(model, false);
  const showBar = model.status === "downloading" || model.status === "paused" || (model.status === "waiting" && model.bytes > 0);
  const warnLine = model.status === "failed" || (selected && !canRun);
  const showFooter = model.status !== "ready" && (model.status !== "absent" || selected);
  const footerText = model.status === "absent"
    ? "Can't run until downloaded"
    : selected && !canRun ? `Can't run · ${line}` : line;

  return (
    <View
      style={[
        styles.modelRow,
        !last && { borderBottomWidth: 1, borderBottomColor: t.c.lineSoft },
        selected && canRun && { backgroundColor: t.c.selected },
      ]}
      accessibilityLabel={`${name} model`}
    >
      <View style={styles.modelTop}>
        <Pressable
          style={styles.modelSelect}
          disabled={off || !canRun}
          onPress={onSelect}
          onLongPress={canRun ? remove : undefined}
          accessibilityRole="radio"
          accessibilityState={{ selected: selected && canRun, disabled: off || !canRun }}
          accessibilityLabel={`Speech to text ${name}`}
        >
          <Radio selected={selected} canRun={canRun} />
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: selected && canRun ? t.font.uiMedium : t.font.ui }}>{name}</Text>
        </Pressable>
        <View style={styles.modelRight}>
          {model.status === "ready" ? (
            <Text style={{ color: selected ? t.c.accent : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{line}</Text>
          ) : null}
          {model.status === "absent" ? pill(`Download · ${sizeLabel(model.size)}`, `Download ${name}`, () => downloadModel(model.model), selected) : null}
          {model.status === "paused" ? pill("Resume", `Resume ${name}`, () => downloadModel(model.model), selected) : null}
          {model.status === "waiting" ? pill("Mobile data", `Use mobile data ${name}`, () => downloadModel(model.model, true), selected) : null}
          {model.status === "failed" ? pill(
            model.problem === "unavailable" ? "Check again" : "Try again",
            `${model.problem === "unavailable" ? "Check again" : "Try again"} ${name}`,
            () => downloadModel(model.model),
            selected,
          ) : null}
          {model.status === "downloading" ? <Text style={{ color: t.c.accent, fontSize: 12 }}>{`${model.percent}%`}</Text> : null}
          {trailing}
        </View>
      </View>
      <Pressable style={styles.modelBody} accessible={false} disabled={off || !canRun} onPress={onSelect} onLongPress={canRun ? remove : undefined}>
        <Text style={{ color: t.c.idle, fontSize: 12 }}>{MODEL_HINTS[model.model]}</Text>
        {showFooter ? (
          <View style={styles.modelFooter}>
            <Text style={{ color: warnLine ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{footerText}</Text>
            {showBar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }]}>
                <View style={{ width: `${model.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

/** Settings › Voice input & Speech to text: mic toggles above, then one unified list of speech engines. */
function VoiceSettings({ h }: { h: (text: string) => ReactNode }) {
  const t = useTheme();
  const s = useSettings();
  const models = useModelStates();
  const npu = npuSupported();
  const hexReady = canDictate();
  const availableModels = MODELS.filter((m) => npu || m !== "whisperNpu");
  const otherModels = availableModels.filter((m) => m !== "whisper" && m !== "whisperNpu");
  const last = useDictation((d) => d.last);
  const off = !s.voiceInput;
  const active = effectiveEngine(s.voiceEngine, npu);
  const warning = !off ? selectedEngineWarning(s.voiceEngine, models, hexReady, npu) : null;
  const onSelectWhisper = useCallback((e: "whisper" | "whisperNpu") => s.update({ voiceEngine: e }), [s]);
  const onDeleted = (deleted: ModelId[]) => {
    if (!models) return;
    if (active === "hex" || !deleted.includes(active)) return;
    const next = fallbackEngineAfterDelete(deleted, models, availableModels, hexReady);
    if (next) s.update({ voiceEngine: next });
  };
  return (
    <>
      {h("Voice input")}
      <Row label="Mic in the chat" hint="Speak into the box"><Toggle label="Mic in the chat" value={s.voiceInput} onChange={(v) => s.update({ voiceInput: v })} /></Row>
      <Row label="Send as soon as it's written" hint={s.voiceAfter === "send" ? "What you said is sent once it's written" : "What you said goes in the box to edit and send"} dim={off}>
        <Toggle label="Send as soon as it's written" value={s.voiceAfter === "send"} onChange={(v) => s.update({ voiceAfter: v ? "send" : "box" })} />
      </Row>

      {h("Speech to text")}
      <View style={{ opacity: off ? 0.4 : 1 }}>
        {warning ? (
          <View style={[styles.warnBox, { backgroundColor: t.c.surface, borderColor: t.c.blocked }]}>
            <Text style={{ color: t.c.blocked, fontSize: 12 }} accessibilityLabel="Speech to text warning">{warning}</Text>
          </View>
        ) : null}
        <View style={[styles.modelList, { backgroundColor: t.c.surface, borderColor: t.c.border }]} accessibilityLabel="Speech to text">
          {models ? (
            <>
              <WhisperRow
                whisper={models.whisper}
                whisperNpu={models.whisperNpu}
                npu={npu}
                active={active}
                off={off}
                onSelectEngine={onSelectWhisper}
                onDeleted={onDeleted}
              />
              {otherModels.map((m) => (
                <SpeechModelRow
                  key={m}
                  model={models[m]}
                  selected={active === m}
                  off={off}
                  dependents={dependentsUsing(m, models, availableModels)}
                  models={models}
                  onSelect={() => { if (engineCanRun(m, models, hexReady, npu)) s.update({ voiceEngine: m }); }}
                  onDeleted={onDeleted}
                />
              ))}
            </>
          ) : null}
          <View
            style={[styles.modelRow, active === "hex" && hexReady && { backgroundColor: t.c.selected }]}
            accessibilityLabel="Hex model"
          >
            <View style={styles.modelTop}>
              <Pressable
                style={styles.modelSelect}
                disabled={off || !hexReady}
                onPress={() => s.update({ voiceEngine: "hex" })}
                accessibilityRole="radio"
                accessibilityState={{ selected: active === "hex" && hexReady, disabled: off || !hexReady }}
                accessibilityLabel="Speech to text Hex"
              >
                <Radio selected={active === "hex"} canRun={hexReady} />
                <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: active === "hex" && hexReady ? t.font.uiMedium : t.font.ui }}>Hex</Text>
              </Pressable>
            </View>
            <Pressable style={styles.modelBody} accessible={false} disabled={off || !hexReady} onPress={() => s.update({ voiceEngine: "hex" })}>
              <Text style={{ color: hexReady ? t.c.idle : t.c.blocked, fontSize: 12 }} accessibilityLabel="Hex state">
                {hexReady ? "Hex app" : "Hex app · not answering speech requests"}
              </Text>
            </Pressable>
          </View>
        </View>
        {models ? (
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
        ) : null}
        {last ? <Text style={{ color: t.c.idle, fontSize: 12, marginTop: 8 }} accessibilityLabel="Last dictation">{`Last dictation: ${dictationLine(last)}`}</Text> : null}
        {models ? (
          <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 6 }}>
            On-phone models keep what you say on this phone. They download on Wi-Fi unless mobile data is on.
          </Text>
        ) : null}
      </View>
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
  track: { height: 3, borderRadius: 2, marginTop: 6, overflow: "hidden" },
  choice: { height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  warnBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  modelList: { borderWidth: 1, borderRadius: 12, overflow: "hidden" },
  modelRow: { paddingHorizontal: 12, paddingVertical: 11 },
  modelTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  modelSelect: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 },
  modelRight: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  modelBody: { paddingLeft: 29, marginTop: 2 },
  modelFooter: { marginTop: 4 },
  modeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 7 },
  modeChoice: { height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  npuSub: { marginTop: 6 },
  npuSubTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  radioDot: { width: 9, height: 9, borderRadius: 5 },
  pill: { height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
