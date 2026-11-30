import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Backing } from "@/storage/backing";

export type ColorTheme = "mono" | "harns" | "lively";
export type Scene = "shark" | "sky" | "rain";

export type Settings = {
  colors: ColorTheme;
  openAsChat: boolean;
  defaultView: "chat" | "terminal";
  animatedBackground: boolean;
  scene: Scene;
  font: string;
  /** The terminal's (and code's) monospace font; the interface is Geist. */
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
