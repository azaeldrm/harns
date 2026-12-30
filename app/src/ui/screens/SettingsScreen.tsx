import Constants from "expo-constants";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "@/ui/Text";
import { askWatchPermissions } from "@/services/watch-permissions";
import { links } from "@/services/links";
import { MODEL_NAMES, deleteModel, dictationLine, effectiveEngine, fallbackEngineAfterDelete, gpuSupported, modelLine, npuSupported, offeredModels, sizeLabel, type ModelId, type ModelState } from "roar";
import { downloadModel, useModelStates } from "@/services/voice";
import { useDictation, useMachines, useSettings, useUi } from "@/stores";
import { MODEL_STYLES, STATS_PARTS, modelStyle, partOn } from "@harns/core/model/stats-parts.js";
import { CHAT_FONT_CHOICES, UI_FONT_CHOICES, type Settings, type StatsPartId, type VoiceEngine } from "@/stores/settings";
import { Group, PictureCard, Toggle } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { ChatPane } from "@/ui/panes";
import { HoxusSettings } from "@/ui/screens/HoxusSettings";
import { openKeyBarEditor } from "@/ui/screens/KeyBarSheet";
import { MachinesSettings } from "@/ui/screens/MachinesSettings";
import {
  SETTINGS_SECTIONS,
  notificationPermissionIssue,
  sectionById,
  sectionSubtitle,
  useHoxusAccess,
  useWatchPermissions,
  type SectionStatusInput,
  type SettingsSectionId,
} from "@/ui/screens/settings-sections";
import { MONO_FONTS, UI_FONTS, themeFor, useTheme } from "@/ui/theme";
import { ScrollView, stillTrack } from "@/ui/still";
import { useTopInset } from "@/ui/insets";
import { useColumnPad } from "@/ui/useColumnPad";
import { background } from "@/services/background";

const COLOURS: { key: Settings["colors"]; label: string }[] = [{ key: "harns", label: "harns" }, { key: "mono", label: "Monochrome" }, { key: "lively", label: "Lively" }, { key: "eink", label: "E Ink" }];
export const FONT_CHOICES = ["Geist Mono", "JetBrains Mono"] as const;
export const IDLE_STOP_MIN = [2, 5, 10, 15] as const;
export const MAX_HOURS = [1, 2, 4] as const;

const MENU_ICON_SIZE = 22;
const MENU_ICON_STROKE = 1.6;
const RAIL_ICON_SIZE = 19;
const RAIL_ICON_STROKE = 1.75;

/** Shared live status for every row in the Settings menu (phone list and tablet rail). */
function useSettingsMenuStatuses(): SectionStatusInput {
  const { status: notificationsStatus } = useWatchPermissions();
  const { access: hoxusAccess } = useHoxusAccess();
  const voiceInput = useSettings((s) => s.voiceInput);
  const voiceEngine = useSettings((s) => s.voiceEngine);
  const models = useModelStates();
  const npu = npuSupported();
  const machines = useMachines((m) => m.machines);
  const version = Constants.expoConfig?.version ?? "0.1.0";
  return useMemo(() => ({
    notificationsStatus,
    voiceInput,
    voiceEngine,
    npu,
    models,
    hoxusAccess,
    machines,
    version,
  }), [notificationsStatus, voiceInput, voiceEngine, npu, models, hoxusAccess, machines, version]);
}

/** Attention mark ("!") shown when a section needs user action (reason is on the parent row's label). */
function AttentionRing({ id }: { id: SettingsSectionId }) {
  const t = useTheme();
  return (
    <View
      testID={`attention-${id}`}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.mark, { borderColor: t.c.blocked }]}
    >
      <Text style={{ color: t.c.blocked, fontSize: 10.5, fontWeight: "600", lineHeight: 12 }}>!</Text>
    </View>
  );
}

/** Phone Settings list: eight rows with icon, name, second line (or blocked reason), optional "!" ring, and chevron. */
export function SettingsMenuScreen() {
  const t = useTheme();
  const top = useTopInset();
  const status = useSettingsMenuStatuses();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
      <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={styles.menuScroll} accessibilityLabel="Settings">
        <Text accessibilityRole="header" style={[styles.menuTitle, { color: t.c.foreground }]}>Settings</Text>
        <View style={styles.menuList}>
          {SETTINGS_SECTIONS.map((s) => {
            const alert = sectionSubtitle(s, status);
            return (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                accessibilityLabel={alert.warn ? `${s.name}, ${alert.line}` : s.name}
                accessibilityHint={alert.warn ? undefined : alert.line}
                onPress={() => {
                  useUi.getState().setSettingsSection(s.id);
                  router.push({ pathname: "/settings/[section]", params: { section: s.id } });
                }}
                style={({ pressed }) => [
                  styles.menuRow,
                  pressed && !t.eink && { backgroundColor: t.c.selected },
                ]}
              >
                <Icon name={s.icon} size={MENU_ICON_SIZE} strokeWidth={MENU_ICON_STROKE} color={t.c.muted} />
                <View style={styles.menuText}>
                  <Text style={{ fontSize: 15.5, fontFamily: t.font.uiMedium, color: t.c.foreground }}>{s.name}</Text>
                  <Text numberOfLines={1} style={{ fontSize: 12.5, marginTop: 1, color: alert.warn ? t.c.blocked : t.c.idle }}>{alert.line}</Text>
                </View>
                {alert.warn ? <AttentionRing id={s.id} /> : null}
                <Icon name="chevron-right" size={16} color={t.c.dim} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** Tablet left rail: covers the machines while Settings is open, with Close button and name-only rows. */
export function SettingsRail({ section, onSelect, onClose }: { section: SettingsSectionId; onSelect: (id: SettingsSectionId) => void; onClose: () => void }) {
  const t = useTheme();
  const top = useTopInset();
  const status = useSettingsMenuStatuses();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
      <View style={styles.bar}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close settings" style={styles.barBtn}>
          <View style={styles.backIcon}>
            <Icon name="chevron-right" size={22} color={t.c.idle} />
          </View>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.barTitle, { color: t.c.foreground }]}>Settings</Text>
      </View>
      <ScrollView accessibilityLabel="Settings sections" contentContainerStyle={styles.railList}>
        {SETTINGS_SECTIONS.map((s) => {
          const selected = s.id === section;
          const alert = sectionSubtitle(s, status);
          return (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={alert.warn ? `${s.name}, ${alert.line}` : s.name}
              accessibilityState={{ selected }}
              onPress={() => onSelect(s.id)}
              style={({ pressed }) => [
                styles.railRow,
                { borderColor: t.eink && selected ? t.c.foreground : "transparent", borderWidth: t.eink && selected ? 1.5 : 1 },
                !t.eink && (selected || pressed) && { backgroundColor: t.c.selected },
              ]}
            >
              <Icon name={s.icon} size={RAIL_ICON_SIZE} strokeWidth={RAIL_ICON_STROKE} color={selected ? t.c.foreground : t.c.muted} />
              <Text numberOfLines={1} style={[styles.railName, { fontFamily: t.font.uiMedium, color: selected ? t.c.foreground : t.c.muted }]}>{s.name}</Text>
              {alert.warn ? <AttentionRing id={s.id} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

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

/** Short chooser warning when the stored speech engine can't run right now; null when it's ready to use. */
export function selectedEngineWarning(engine: VoiceEngine, models: Record<ModelId, ModelState> | null, npu: boolean): string | null {
  const eff = effectiveEngine(engine, npu);
  if (!models) return null;
  const m = models[eff];
  if (m.status === "ready") return null;
  const name = MODEL_NAMES[eff];
  if (m.status === "downloading") return `${name} is downloading.`;
  if (m.status === "waiting") return `${name} is waiting for Wi-Fi. Use mobile data or wait for Wi-Fi.`;
  if (m.status === "paused") return `${name} download is paused. Resume it below.`;
  if (m.status === "failed") return `${name} can't run. Try again below.`;
  return `${name} isn't downloaded yet. Download it below.`;
}

const MODEL_ORDER: readonly ModelId[] = ["whisper", "cohere2b", "whisperSmall", "nano"];
const MODEL_TITLES: Partial<Record<ModelId, string>> = {
  whisper: "Whisper Large v3 Turbo",
  cohere2b: "Cohere Transcribe 2.0",
};

function runMode(model: ModelId, npu: boolean, gpu: boolean): "NPU" | "GPU" | "CPU" {
  if (model === "whisper") return npu ? "NPU" : gpu ? "GPU" : "CPU";
  if (model === "cohere2b" || model === "nano") return npu ? "NPU" : "CPU";
  return "CPU";
}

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

/** One speech model row: radio, state or download control, run-mode label, and delete/cancel action. */
function ModelRow({ model, runsOn, active, off, onSelect, onDeleted }: {
  model: ModelState;
  runsOn: "NPU" | "GPU" | "CPU";
  active: VoiceEngine;
  off: boolean;
  onSelect: (m: ModelId) => void;
  onDeleted: (deleted: ModelId[]) => void;
}) {
  const t = useTheme();
  const name = MODEL_NAMES[model.model];
  const title = MODEL_TITLES[model.model] ?? name;
  const ready = model.status === "ready";
  const selected = active === model.model;
  const transferring = model.status === "downloading" || model.status === "waiting" || model.status === "paused" || (model.status === "failed" && model.bytes > 0);
  const [want, setWant] = useState(false);

  useEffect(() => {
    if (want && ready) {
      setWant(false);
      onSelect(model.model);
    }
  }, [want, ready, onSelect, model.model]);

  const download = (mobileData = false) => { setWant(true); downloadModel(model.model, mobileData); };
  const remove = () => Alert.alert(
    ready ? `Delete ${name}?` : `Stop downloading ${name}?`,
    ready ? `Frees ${sizeLabel(model.bytes)}. To use it again, download it again.` : `What's downloaded (${sizeLabel(model.bytes)}) is deleted.`,
    [
      { text: "Cancel", style: "cancel" },
      { text: ready ? "Delete" : "Stop", style: "destructive", onPress: () => {
        setWant(false);
        background((async () => {
          await deleteModel(model.model);
          onDeleted([model.model]);
        })());
      } },
    ],
  );

  const pill = (label: string, a11y: string, onPress: () => void, emphasize = false) => (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={4}
      style={[styles.pill, { borderColor: emphasize ? t.c.accent : t.c.border, backgroundColor: emphasize ? t.c.selected : t.c.raised }, t.eink && { backgroundColor: t.c.background, borderWidth: emphasize ? 2 : 1, borderStyle: off ? "dashed" : "solid" }]}>
      <Text style={{ color: emphasize ? t.c.foreground : t.c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );

  const line = modelLine(model);
  const showFooter = !ready && (model.status !== "absent" || selected);
  const footerText = model.status === "absent"
    ? "Can't run until downloaded"
    : selected ? `Can't run · ${line}` : line;
  const showBar = model.status === "downloading" || model.status === "paused" || (model.status === "waiting" && model.bytes > 0);
  const warn = model.status === "failed" || (selected && !ready);

  return (
    <View style={[styles.modelRow, selected && ready && { backgroundColor: t.c.selected }]} accessibilityLabel={`${name} model`}>
      <View style={styles.modelTop}>
        <Pressable style={styles.modelSelect} disabled={off || !ready} onPress={() => onSelect(model.model)} onLongPress={ready ? remove : undefined}
          accessibilityRole="radio" accessibilityState={{ selected: selected && ready, disabled: off || !ready }} accessibilityLabel={`Speech to text ${name}`}>
          <Radio selected={selected} canRun={ready} />
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: t.c.foreground, fontSize: 14.5, fontFamily: selected && ready ? t.font.uiMedium : t.font.ui }}>{title}</Text>
        </Pressable>
        <View style={styles.modelRight}>
          {ready || transferring ? (
            <Pressable onPress={remove} disabled={off} accessibilityRole="button" accessibilityLabel={ready ? `Delete ${name}` : `Cancel download ${name}`} hitSlop={8} style={styles.iconBtn}>
              <Icon name="x" size={14} color={t.c.idle} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.modelBody}>
        {model.status !== "downloading" ? (
          <View style={styles.stateSlot}>
            {ready ? (
              <Text style={{ color: selected ? t.c.accent : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{line}</Text>
            ) : model.status === "paused" ? (
              pill("Resume", `Resume ${name}`, () => download(false), selected)
            ) : model.status === "waiting" ? (
              pill("Mobile data", `Use mobile data ${name}`, () => download(true), selected)
            ) : model.status === "failed" ? (
              pill("Try again", `Try again ${name}`, () => download(false), selected)
            ) : (
              pill(`Download · ${sizeLabel(model.size)}`, `Download ${name}`, () => download(false), selected)
            )}
          </View>
        ) : null}
        {showFooter ? (
          <View style={styles.modelFooter}>
            <Text style={{ color: warn ? t.c.blocked : t.c.idle, fontSize: 12 }} accessibilityLabel={`${name} state`}>{footerText}</Text>
            {showBar ? (
              <View style={[styles.track, { backgroundColor: t.c.hover }, stillTrack(t)]}>
                <View style={{ width: `${model.percent}%`, height: "100%", borderRadius: 2, backgroundColor: t.c.accent }} />
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={styles.modeRow} accessibilityLabel={`${name} run mode`}>
          <View accessible accessibilityLabel={`${name} on ${runsOn}`} style={[styles.modeChoice, { borderColor: t.c.accent, backgroundColor: t.eink ? t.c.foreground : t.c.selected }]}>
            <Text style={{ color: t.eink ? t.c.background : t.c.foreground, fontSize: 12 }}>{runsOn}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/** Settings › Voice input: Microphone toggles above, then the on-phone speech models. */
function VoiceSettings({ first }: { first?: boolean } = {}) {
  const t = useTheme();
  const s = useSettings();
  const models = useModelStates();
  const npu = npuSupported();
  const gpu = gpuSupported();
  const availableModels = offeredModels(npu);
  const rows = MODEL_ORDER.filter((m) => availableModels.includes(m));
  const last = useDictation((d) => d.last);
  const off = !s.voiceInput;
  const active = effectiveEngine(s.voiceEngine, npu);
  const warning = !off ? selectedEngineWarning(s.voiceEngine, models, npu) : null;
  const onSelect = useCallback((e: VoiceEngine) => s.update({ voiceEngine: e }), [s]);
  const onDeleted = (deleted: ModelId[]) => {
    if (!models || !deleted.includes(active)) return;
    const next = fallbackEngineAfterDelete(deleted, models, availableModels);
    if (next) s.update({ voiceEngine: next });
  };
  return (
    <>
      <Group first={first} title="Microphone">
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
              {last ? <Text style={{ color: t.c.idle, fontSize: 12, marginTop: 8 }} accessibilityLabel="Last dictation">{`Last dictation: ${dictationLine(last)}`}</Text> : null}
              <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 6 }}>
                What you say stays on this phone. Models download on Wi-Fi unless mobile data is on.
              </Text>
            </View>
          }
        >
          {rows.map((m) => (
            <ModelRow
              key={m}
              model={models[m]}
              runsOn={runMode(m, npu, gpu)}
              active={active}
              off={off}
              onSelect={onSelect}
              onDeleted={onDeleted}
            />
          ))}
          <Row label="Download on mobile data" hint="Download models without Wi-Fi">
            <Toggle
              label="Download on mobile data"
              value={s.voiceMobileData}
              onChange={(v) => s.update({ voiceMobileData: v })}
            />
          </Row>
        </Group>
      ) : null}
    </>
  );
}

/** One Settings section's page: phone gets a Back bar; tablet shows the section heading in the scroll pane. */
export function SettingsSectionScreen({ section, mode = "phone", onBack }: { section: SettingsSectionId; mode?: "phone" | "tablet"; onBack?: () => void }) {
  const t = useTheme();
  const top = useTopInset();
  const pad = useColumnPad();
  const pane = useContext(ChatPane);
  const windowWidth = useWindowDimensions().width;
  const wideCards = (pane?.width ?? windowWidth) >= 480;
  const { status: watchStatus, recheck } = useWatchPermissions();
  const permissionIssue = notificationPermissionIssue(watchStatus);
  const s = useSettings();
  const set = s.update;
  const machines = useMachines((m) => m.machines);
  const [versions, setVersions] = useState<Record<string, string>>({});
  const meta = sectionById(section);

  useFocusEffect(useCallback(() => {
    if (section !== "about") return;
    let cancelled = false;
    for (const m of machines) {
      links.service(m.id)?.conn?.call("server.status", {}).then((r: any) => {
        if (!cancelled) setVersions((v) => ({ ...v, [m.id]: r?.version ?? "?" }));
      }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [section, machines]));

  const first = mode === "phone";
  const renderSection = () => {
    switch (section) {
      case "general":
        return (
          <>
            <Group first={first} title="Colours">
              <View testID="colours-cards" style={[styles.cards, wideCards && styles.cardsWide]}>
                {COLOURS.map((c) => (
                  <PictureCard key={c.key} selected={s.colors === c.key} label={c.label} onPress={() => set({ colors: c.key })} style={wideCards ? styles.cardWide : styles.card}>
                    <ColourPreview name={c.key} />
                  </PictureCard>
                ))}
              </View>
              {s.colors === "eink" ? <Text style={[styles.einkHint, { color: t.c.idle }]}>E Ink: black on white, and nothing moves.</Text> : null}
            </Group>
            <Group title="Font">
              <FontCards label="App font" hint="Every label, the tree and headers: all but a chat under its header" items={UI_FONT_CHOICES} value={s.appFont}
                onChange={(v) => set({ appFont: v })} face={(v) => UI_FONTS[v].ui} sample="Readable at a glance." />
            </Group>
            <Group title="Context bar">
              <Row label="Shows" hint="The tree's bars and the chat's gauge" stacked>
                <Choices label="Context bar" items={["fill", "health"] as const} value={s.contextBar} onChange={(v) => set({ contextBar: v })}
                  format={(v) => (v === "fill" ? "Fill" : "Health bar")} />
              </Row>
            </Group>
            <Group title="Machine tree">
              <Row label="Show agents on folded machines" hint="Keep agents waiting on you or finished unseen under a folded machine">
                <Toggle label="Show agents on folded machines" value={s.foldedAgents} onChange={(v) => set({ foldedAgents: v })} />
              </Row>
            </Group>
          </>
        );
      case "chat":
        return (
          <>
            <Group first={first} title="Opening an agent">
              <Row label="Open agents as a chat" hint="Else their terminal"><Toggle label="Open agents as a chat" value={s.openAsChat} onChange={(v) => set({ openAsChat: v })} /></Row>
              <Row label="New sessions" hint="For agents harns can read" dim={!s.openAsChat}>
                <Choices label="New sessions" items={["chat", "terminal"] as const} value={s.defaultView} onChange={(v) => set({ defaultView: v })} format={(v) => (v === "chat" ? "Chat" : "Terminal")} disabled={!s.openAsChat} />
              </Row>
            </Group>
            <Group title="Chat">
              <FontCards label="Chat font" hint="Everything under a chat's header. Default: the app font" items={CHAT_FONT_CHOICES} value={s.chatFont}
                onChange={(v) => set({ chatFont: v })} face={(v) => UI_FONTS[v === "default" ? s.appFont : v].ui} sample="Readable at a glance." name={(v) => (v === "default" ? "Default" : v)} />
            </Group>
            <Group title="Terminal">
              <FontCards label="Terminal font" hint="Also code in chats" items={FONT_CHOICES} value={s.terminalFont}
                onChange={(v) => set({ terminalFont: v })} face={(v) => MONO_FONTS[v]} sample="$ git status" />
              <Pressable
                onPress={openKeyBarEditor}
                accessibilityRole="button"
                accessibilityLabel="Key bar"
                style={({ pressed }) => [styles.sw, pressed && !t.eink && { backgroundColor: t.c.hover }]}
              >
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={{ color: t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }}>Key bar</Text>
                  <Text style={{ color: t.c.idle, fontSize: 12 }}>{`${s.terminalKeys.length} keys · Also: long-press the key bar`}</Text>
                </View>
                <Icon name="chevron-right" size={16} color={t.c.dim} />
              </Pressable>
            </Group>
          </>
        );
      case "voice-input":
        return <VoiceSettings first={first} />;
      case "stats":
        return (
          <Group first={first} title="Parts">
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
        );
      case "notifications":
        return (
          <>
            {permissionIssue ? (
              <Group first={first}>
                <View style={styles.sw}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.c.blocked, fontSize: 14.5, fontFamily: t.font.ui }}>{permissionIssue.line}</Text>
                    <Text style={{ color: t.c.idle, fontSize: 12, marginTop: 1 }}>{permissionIssue.hint}</Text>
                  </View>
                </View>
                <Pressable onPress={() => background(askWatchPermissions().then(() => setTimeout(() => background(recheck()), 1500)))} accessibilityRole="button" accessibilityLabel="Allow notifications and background">
                  <Text style={{ color: t.c.accent, fontSize: 13.5, paddingHorizontal: 12, paddingVertical: 14, textDecorationLine: t.eink ? "underline" : "none" }}>Allow notifications and running in the background…</Text>
                </Pressable>
              </Group>
            ) : null}
            <Group first={first && !permissionIssue} title="Notify me">
              <Row label="When an agent needs you" hint="Questions and permission prompts"><Toggle label="When an agent needs you" value={s.notifyNeedsYou} onChange={(v) => set({ notifyNeedsYou: v })} /></Row>
              <Row label="When an agent finishes"><Toggle label="When an agent finishes" value={s.notifyDone} onChange={(v) => set({ notifyDone: v })} /></Row>
            </Group>
            <Group title="Watching in the background">
              <Row label="Stop watching after idle" hint="In the background, once every agent is idle" stacked>
                <Choices label="Stop watching after" items={IDLE_STOP_MIN} value={s.watchIdleStopMin as (typeof IDLE_STOP_MIN)[number]} onChange={(v) => set({ watchIdleStopMin: v })} format={(v) => `${v}m`} />
              </Row>
              <Row label="Watch at most">
                <Choices label="Watch at most" items={MAX_HOURS} value={s.watchMaxHours as (typeof MAX_HOURS)[number]} onChange={(v) => set({ watchMaxHours: v })} format={(v) => `${v}h`} />
              </Row>
            </Group>
          </>
        );
      case "voice-assistant":
        return <HoxusSettings first={first} />;
      case "machines":
        return <MachinesSettings first={first} />;
      case "about":
        return (
          <Group first={first} label="About">
            <View style={styles.about}>
              <Text style={{ color: t.c.foreground, fontSize: 13.5 }}>harns {Constants.expoConfig?.version ?? "0.1.0"}{process.env.EXPO_PUBLIC_COMMIT ? ` (${process.env.EXPO_PUBLIC_COMMIT})` : ""}</Text>
              <Text style={{ color: t.c.idle, fontSize: 12.5 }}>Expo SDK {Constants.expoConfig?.sdkVersion ?? "?"}</Text>
              {machines.map((m) => <Text key={m.id} style={{ color: t.c.idle, fontSize: 12.5 }} accessibilityLabel={`hc on ${m.name}`}>{m.name}: hc {versions[m.id] ?? "—"}</Text>)}
            </View>
          </Group>
        );
    }
  };

  if (mode === "tablet") {
    return (
      <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
        <ScrollView key={section} style={{ backgroundColor: t.c.background }} contentContainerStyle={[styles.tabletBody, { paddingHorizontal: pad }]} accessibilityLabel="Settings">
          <Text accessibilityRole="header" style={[styles.tabletTitle, { color: t.c.foreground }]}>{meta.name}</Text>
          {renderSection()}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
      <View style={styles.bar}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.barBtn}>
          <View style={styles.backIcon}>
            <Icon name="chevron-right" size={22} color={t.c.idle} />
          </View>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.barTitle, { color: t.c.foreground }]}>{meta.name}</Text>
      </View>
      <ScrollView key={section} style={{ backgroundColor: t.c.background }} contentContainerStyle={[styles.phoneBody, { paddingHorizontal: pad }]} accessibilityLabel="Settings">
        {renderSection()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  menuScroll: { paddingBottom: 16 },
  menuTitle: { fontSize: 24, fontWeight: "600", paddingTop: 22, paddingBottom: 12, paddingHorizontal: 20 },
  menuList: { gap: 2, paddingHorizontal: 8 },
  menuRow: { minHeight: 60, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, gap: 16, flexDirection: "row", alignItems: "center" },
  menuText: { flex: 1, minWidth: 0 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 8 },
  barBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  backIcon: { transform: [{ rotate: "180deg" }] },
  barTitle: { fontSize: 17, fontWeight: "600" },
  railList: { gap: 2, paddingTop: 4, paddingHorizontal: 8, paddingBottom: 16 },
  railRow: { minHeight: 46, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, gap: 13, flexDirection: "row", alignItems: "center" },
  railName: { flex: 1, minWidth: 0, fontSize: 14.5 },
  mark: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  phoneBody: { paddingTop: 0, paddingBottom: 40 },
  tabletBody: { paddingBottom: 40 },
  tabletTitle: { fontSize: 24, fontWeight: "600", paddingTop: 18, paddingHorizontal: 4, paddingBottom: 4 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12 },
  cardsWide: { flexWrap: "nowrap" },
  card: { flexBasis: "45%", flexGrow: 1 },
  cardWide: { flex: 1, flexBasis: 0, minWidth: 0 },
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
  footnote: { paddingHorizontal: 4 },
  about: { gap: 4, paddingHorizontal: 12, paddingVertical: 12 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  radioDot: { width: 9, height: 9, borderRadius: 5 },
  pill: { height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
