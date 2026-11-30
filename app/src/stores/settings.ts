import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Backing } from "@/storage/backing";

export type ColorTheme = "mono" | "harns" | "lively";
export type Scene = "shark" | "sky" | "rain";
/** The interface font: Geist (the desktop's), the two bundled monospace fonts, or the phone's own sans-serif or serif. */
export type UiFont = "Geist" | "Geist Mono" | "JetBrains Mono" | "System" | "Serif";
export const UI_FONT_CHOICES: readonly UiFont[] = ["Geist", "Geist Mono", "JetBrains Mono", "System", "Serif"];

export type Settings = {
  colors: ColorTheme;
  openAsChat: boolean;
  defaultView: "chat" | "terminal";
  animatedBackground: boolean;
  scene: Scene;
  /** The interface font: every label, the tree and chat text. */
  font: UiFont;
  /** The terminal's (and code's) monospace font. */
  terminalFont: "Geist Mono" | "JetBrains Mono";
  notifyNeedsYou: boolean;
  notifyDone: boolean;
  watchIdleStopMin: number;
  watchMaxHours: number;
  usagePlace: "strip" | "off";
};

/** SPEC §8 defaults. */
export const DEFAULT_SETTINGS: Settings = {
  colors: "mono",
  openAsChat: true,
  defaultView: "chat",
  animatedBackground: true,
  scene: "shark",
  font: "Geist",
  terminalFont: "Geist Mono",
  notifyNeedsYou: true,
  notifyDone: false,
  watchIdleStopMin: 5,
  watchMaxHours: 4,
  usagePlace: "strip",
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
  // an interface font this version doesn't offer (an old "Chat font" value) falls back to Geist
  if (!UI_FONT_CHOICES.includes(initial.font)) initial.font = DEFAULT_SETTINGS.font;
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
