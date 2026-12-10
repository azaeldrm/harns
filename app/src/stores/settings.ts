import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { ModelId } from "harns-voice";
import type { Backing } from "@/storage/backing";

export type ColorTheme = "mono" | "harns" | "lively";
/** The interface font: Geist (the desktop's), the two bundled monospace fonts, or the phone's own sans-serif or serif. */
export type UiFont = "Geist" | "Geist Mono" | "JetBrains Mono" | "System" | "Serif";
export const UI_FONT_CHOICES: readonly UiFont[] = ["Geist", "Geist Mono", "JetBrains Mono", "System", "Serif"];

export type VoiceEngine = ModelId | "hex";
export const VOICE_ENGINES: readonly VoiceEngine[] = ["whisper", "nano", "whisperNpu", "hex"];

export type Settings = {
  colors: ColorTheme;
  openAsChat: boolean;
  defaultView: "chat" | "terminal";
  /** The interface font: every label, the tree and chat text. */
  font: UiFont;
  /** The terminal's (and code's) monospace font. */
  terminalFont: "Geist Mono" | "JetBrains Mono";
  notifyNeedsYou: boolean;
  notifyDone: boolean;
  watchIdleStopMin: number;
  watchMaxHours: number;
  usagePlace: "strip" | "off";
  /** How the context window reads, as the desktop's Settings › Context bar: "fill", what's used (a ring in the
   *  composer, the tree's bars filling), or "health", what's left (a pixel heart, the bars draining). */
  contextBar: "fill" | "health";
  /** The chat's mic (Settings › Voice input). */
  voiceInput: boolean;
  /** Who turns speech into text: a model on this phone (once it's downloaded), or Hex (services/voice). */
  voiceEngine: VoiceEngine;
  /** What the mic does with the words: "box" writes them into the reply box to edit; "send" sends them at once. */
  voiceAfter: "box" | "send";
  /** Allow downloading and updating on-phone speech models over mobile data without waiting for Wi-Fi. */
  voiceMobileData: boolean;
  /** Which defaults the saved settings have seen (see SETTINGS_VERSION). */
  version: number;
};

/**
 * 2: "When an agent finishes" became on by default (it was off, so a finished agent never notified); settings saved
 * before it get it turned on once.
 */
export const SETTINGS_VERSION = 2;

/** SPEC §8 defaults. */
export const DEFAULT_SETTINGS: Settings = {
  colors: "mono",
  openAsChat: true,
  defaultView: "chat",
  font: "Geist",
  terminalFont: "Geist Mono",
  notifyNeedsYou: true,
  notifyDone: true,
  watchIdleStopMin: 5,
  watchMaxHours: 4,
  usagePlace: "strip",
  contextBar: "fill",
  voiceInput: true,
  voiceEngine: "whisper",
  voiceAfter: "box",
  voiceMobileData: false,
  version: SETTINGS_VERSION,
};

export type SettingsStore = Settings & { update(patch: Partial<Settings>): void };
const KEY = "settings";

/** A settings store persisted to `backing` under "settings"; unknown or missing keys fall back to the defaults. */
export function createSettingsStore(backing: Backing): UseBoundStore<StoreApi<SettingsStore>> {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(backing.getString(KEY) ?? "{}");
  } catch {
    saved = {};
  }
  const initial = { ...DEFAULT_SETTINGS, ...pick(saved) };
  if ((saved.version ?? 1) < 2) initial.notifyDone = true;
  initial.version = SETTINGS_VERSION;
  // an interface font this version doesn't offer (an old "Chat font" value) falls back to Geist
  if (!UI_FONT_CHOICES.includes(initial.font)) initial.font = DEFAULT_SETTINGS.font;
  // "phone", from when Whisper was the only model on the phone, is Whisper; so is anything this version doesn't offer
  if (!VOICE_ENGINES.includes(initial.voiceEngine)) initial.voiceEngine = DEFAULT_SETTINGS.voiceEngine;
  return create<SettingsStore>((set, get) => ({
    ...initial,
    update(patch) {
      set(pick(patch));
      const { update: _, ...values } = get();
      backing.set(KEY, JSON.stringify(values));
    },
  }));
}

/** Only known settings keys survive (old or mistyped keys are dropped). */
function pick(p: Partial<Settings>): Partial<Settings> {
  return Object.fromEntries(Object.entries(p).filter(([k]) => k in DEFAULT_SETTINGS)) as Partial<Settings>;
}
