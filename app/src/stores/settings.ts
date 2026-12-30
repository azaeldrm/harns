import { create, type StoreApi, type UseBoundStore } from "zustand";
import { MODELS, type ModelId } from "roar";
import { MODEL_STYLES, STATS_PARTS, modelSpanView, modelStyle } from "@harns/core/model/stats-parts.js";
import { showFoldedAgents } from "@harns/core/model/folded-agents.js";
import type { Backing } from "@/storage/backing";
import { DEFAULT_KEYBAR, cleanKeyBar } from "@/ui/terminal/keybar";

/** One part of the Stats tab, in core's STATS_PARTS catalogue. */
export type StatsPartId = "today" | "limits" | "activity" | "models" | "machines" | "containers" | "week";

/** "eink": the phone's own, black on white with nothing moving (an E Ink screen). */
export type ColorTheme = "mono" | "harns" | "lively" | "eink";
/** A font for the app or the chat: Geist (the desktop's), the two bundled monospace fonts, or the phone's own sans-serif or serif. */
export type UiFont = "Geist" | "Geist Mono" | "JetBrains Mono" | "System" | "Serif";
export const UI_FONT_CHOICES: readonly UiFont[] = ["Geist", "Geist Mono", "JetBrains Mono", "System", "Serif"];
/** The chat's own font, as the desktop's chat Font cards: "default" is the app font. */
export type ChatFont = UiFont | "default";
export const CHAT_FONT_CHOICES: readonly ChatFont[] = ["default", ...UI_FONT_CHOICES];

export type VoiceEngine = ModelId;
export const VOICE_ENGINES: readonly VoiceEngine[] = MODELS;

const LEGACY_VOICE_ENGINES: Record<string, VoiceEngine> = {
  whisperNpu: "whisper",
  cohere2bNpu: "cohere2b",
  hex: "whisper",
};

/** Maps a saved engine id (including retired ids) to a current ModelId, or null if unknown. */
export function mapVoiceEngine(value: unknown): VoiceEngine | null {
  if (typeof value !== "string") return null;
  if ((VOICE_ENGINES as readonly string[]).includes(value)) return value as VoiceEngine;
  return LEGACY_VOICE_ENGINES[value] ?? null;
}

export type Settings = {
  colors: ColorTheme;
  openAsChat: boolean;
  defaultView: "chat" | "terminal";
  /** Every label, the tree, headers and Settings: all but a chat under its header. */
  appFont: UiFont;
  /** A chat, everything under its header (and New agent's task box). */
  chatFont: ChatFont;
  /** The terminal's (and code's) monospace font. */
  terminalFont: "Geist Mono" | "JetBrains Mono";
  /** The terminal's text size in sp (TERMINAL_FONT_SIZE); a pinch on the terminal changes it. */
  terminalFontSize: number;
  /** Ordered ids of the keys shown on the terminal's key bar. */
  terminalKeys: string[];
  notifyNeedsYou: boolean;
  notifyDone: boolean;
  watchIdleStopMin: number;
  watchMaxHours: number;
  /** Which parts of the Stats tab show; missing keys take core's default (partOn). */
  statsParts: Partial<Record<StatsPartId, boolean>>;
  /** How the Stats tab's Models part draws (MODEL_STYLES). */
  modelsStyle: string;
  /** Which span the Stats tab's Models part covers (MODEL_SPANS). */
  modelsSpan: string;
  /** How the context window reads, as the desktop's Settings › Context bar: "fill", what's used (a pie in the
   *  composer and the tree's bars, filling), or "health", what's left (both draining). */
  contextBar: "fill" | "health";
  /** Keep waiting (`blocked`) and unseen finished (`done`) agents visible under folded machines. */
  foldedAgents: boolean;
  /** The chat's mic (Settings › Voice input). */
  voiceInput: boolean;
  /** Who turns speech into text: a model on this phone, once it's downloaded (services/voice). */
  voiceEngine: VoiceEngine;
  /** What the mic does with the words: "box" writes them into the reply box to edit; "send" sends them at once. */
  voiceAfter: "box" | "send";
  /** Allow downloading on-phone speech models over mobile data without waiting for Wi-Fi. */
  voiceMobileData: boolean;
  /** Which defaults the saved settings have seen (see SETTINGS_VERSION). */
  version: number;
};

/**
 * 2: "When an agent finishes" became on by default (it was off, so a finished agent never notified); settings saved
 * before it get it turned on once.
 */
export const SETTINGS_VERSION = 2;

/** The terminal text's sizes in sp: the default fits about 53 columns on a ~384dp phone held upright. */
export const TERMINAL_FONT_SIZE = { default: 12, min: 8, max: 24 } as const;

/** A whole size within TERMINAL_FONT_SIZE; anything that isn't a number gives the default. */
export function clampTerminalFontSize(size: unknown): number {
  const { min, max } = TERMINAL_FONT_SIZE;
  if (typeof size !== "number" || !Number.isFinite(size)) return TERMINAL_FONT_SIZE.default;
  return Math.min(max, Math.max(min, Math.round(size)));
}

/** SPEC §8 defaults. */
export const DEFAULT_SETTINGS: Settings = {
  colors: "mono",
  openAsChat: true,
  defaultView: "chat",
  appFont: "Geist",
  chatFont: "default",
  terminalFont: "Geist Mono",
  terminalFontSize: TERMINAL_FONT_SIZE.default,
  terminalKeys: [...DEFAULT_KEYBAR],
  notifyNeedsYou: true,
  notifyDone: true,
  watchIdleStopMin: 5,
  watchMaxHours: 4,
  statsParts: {},
  modelsStyle: MODEL_STYLES[0].id,
  modelsSpan: modelSpanView(undefined).span,
  contextBar: "fill",
  foldedAgents: true,
  voiceInput: true,
  voiceEngine: "whisper",
  voiceAfter: "box",
  voiceMobileData: false,
  version: SETTINGS_VERSION,
};

export type SettingsStore = Settings & {
  update(patch: Partial<Settings>): void;
};
const KEY = "settings";

/** A settings store persisted to `backing` under "settings"; unknown or missing keys fall back to the defaults. */
export function createSettingsStore(backing: Backing): UseBoundStore<StoreApi<SettingsStore>> {
  let saved: Partial<Settings> & { font?: UiFont } = {};
  try {
    saved = JSON.parse(backing.getString(KEY) ?? "{}");
  } catch {
    saved = {};
  }
  const initial = { ...DEFAULT_SETTINGS, ...pick(saved) };
  if ((saved.version ?? 1) < 2) initial.notifyDone = true;
  initial.version = SETTINGS_VERSION;
  // the one Interface font from before the app's and the chat's were separate becomes both, so nothing looks different
  if (saved.font !== undefined) {
    initial.appFont = saved.appFont ?? saved.font;
    initial.chatFont = saved.chatFont ?? saved.font;
  }
  // a font this version doesn't offer falls back to the default
  if (!UI_FONT_CHOICES.includes(initial.appFont)) initial.appFont = DEFAULT_SETTINGS.appFont;
  if (!CHAT_FONT_CHOICES.includes(initial.chatFont)) initial.chatFont = DEFAULT_SETTINGS.chatFont;
  const rawEngine = saved.voiceEngine;
  initial.voiceEngine = mapVoiceEngine(rawEngine) ?? DEFAULT_SETTINGS.voiceEngine;
  initial.terminalFontSize = clampTerminalFontSize(initial.terminalFontSize);
  initial.terminalKeys = cleanKeyBar(initial.terminalKeys);
  initial.statsParts = cleanStatsParts(initial.statsParts);
  initial.modelsStyle = modelStyle(initial.modelsStyle);
  initial.modelsSpan = modelSpanView(initial.modelsSpan).span;
  initial.foldedAgents = showFoldedAgents(initial.foldedAgents);
  if (typeof rawEngine === "string" && rawEngine !== initial.voiceEngine) {
    backing.set(KEY, JSON.stringify(pick(initial)));
  }
  return create<SettingsStore>((set, get) => ({
    ...initial,
    update(patch) {
      const next = pick(patch);
      if ("terminalFontSize" in next) next.terminalFontSize = clampTerminalFontSize(next.terminalFontSize);
      if ("terminalKeys" in next) next.terminalKeys = cleanKeyBar(next.terminalKeys);
      if ("statsParts" in next) next.statsParts = cleanStatsParts(next.statsParts);
      if ("modelsStyle" in next) next.modelsStyle = modelStyle(next.modelsStyle);
      if ("modelsSpan" in next) next.modelsSpan = modelSpanView(next.modelsSpan).span;
      if ("foldedAgents" in next) next.foldedAgents = showFoldedAgents(next.foldedAgents);
      set(next);
      backing.set(KEY, JSON.stringify(pick(get())));
    },
  }));
}

const KNOWN_PARTS = new Set<string>(STATS_PARTS.map((p) => p.id));

/** Keeps only known stats part booleans from a saved or patched map. */
function cleanStatsParts(value: unknown): Partial<Record<StatsPartId, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Partial<Record<StatsPartId, boolean>> = {};
  for (const [k, v] of Object.entries(value)) {
    if (KNOWN_PARTS.has(k) && typeof v === "boolean") out[k as StatsPartId] = v;
  }
  return out;
}

/** Only known settings keys survive (old or mistyped keys are dropped). */
function pick(p: Partial<Settings>): Partial<Settings> {
  return Object.fromEntries(Object.entries(p).filter(([k]) => k in DEFAULT_SETTINGS)) as Partial<Settings>;
}
