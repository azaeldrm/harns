import { createContext, useContext, useMemo, type ReactNode } from "react";
import themes from "@harns/core/tokens/themes.json";
import type { ChatFont, ColorTheme, UiFont } from "@/stores/settings";
import { overlay } from "@harns/core/model/tones.js";

type Colors = (typeof themes.themes.mono)["colors"];

/** One theme as the app uses it: the desktop's colours, the terminal palette, and the phone's own values. */
export type Theme = {
  name: ColorTheme;
  /** E Ink: black on white, borders for fills, and nothing moves. */
  eink: boolean;
  c: Colors & {
    /** The tree's lines: muted mixed into the background (55%), brighter than the desktop's for a phone screen. */
    tree: string;
    lineSoft: string;
    codeBg: string;
    codeFg: string;
    onAccent: string;
    barLow: string;
    barHigh: string;
  };
  ansi: string[];
  cursor: string;
  tintPrograms: boolean;
  harness: Record<string, string>;
  /** The app font (Settings), and the monospace one; inside InChatFont, the chat's. */
  font: UiFontSet & { mono: string };
  /** The font of a chat: everything under its header (Settings › Chat font). */
  chatFont: UiFontSet;
};

/** `a` laid over `b`, `share` of a (0..1), for #rrggbb colours (core's overlay, as the desktop blends). */
export const mix = (a: string, b: string, share: number): string => overlay(a, b, share);

type Face = { fontFamily: string; fontWeight: "normal" | "bold" };
export type UiFontSet = { ui: string; uiMedium: string; uiSemibold: string; faces: Record<Level, Face> };
export type Level = "regular" | "medium" | "semibold";
const files = (regular: string, medium: string, semibold: string): UiFontSet => ({
  ui: regular, uiMedium: medium, uiSemibold: semibold,
  faces: { regular: { fontFamily: regular, fontWeight: "normal" }, medium: { fontFamily: medium, fontWeight: "normal" }, semibold: { fontFamily: semibold, fontWeight: "normal" } },
});
/**
 * The font for each App font and Chat font choice (Settings), as the face for each weight the app uses. A bundled
 * font has one file per weight, so text names the file (Android would fake a weight a file lacks); the phone's own
 * fonts have Roboto Medium, or only regular and bold (Noto Serif).
 */
export const UI_FONTS: Record<UiFont, UiFontSet> = {
  Geist: files("Geist_400Regular", "Geist_500Medium", "Geist_600SemiBold"),
  "Geist Mono": files("GeistMono_400Regular", "GeistMono_500Medium", "GeistMono_600SemiBold"),
  "JetBrains Mono": files("JetBrainsMono_400Regular", "JetBrainsMono_500Medium", "JetBrainsMono_600SemiBold"),
  System: {
    ui: "sans-serif", uiMedium: "sans-serif-medium", uiSemibold: "sans-serif-medium",
    faces: { regular: { fontFamily: "sans-serif", fontWeight: "normal" }, medium: { fontFamily: "sans-serif-medium", fontWeight: "normal" }, semibold: { fontFamily: "sans-serif-medium", fontWeight: "normal" } },
  },
  Serif: {
    ui: "serif", uiMedium: "serif", uiSemibold: "serif",
    faces: { regular: { fontFamily: "serif", fontWeight: "normal" }, medium: { fontFamily: "serif", fontWeight: "normal" }, semibold: { fontFamily: "serif", fontWeight: "bold" } },
  },
};

/** The weight level a style's fontWeight asks for: 500 is medium, 600 and up (or bold) semibold, the rest regular. */
export function levelOf(weight: unknown): Level | null {
  if (weight == null) return null;
  if (weight === "bold") return "semibold";
  const n = Number(weight);
  if (Number.isNaN(n)) return "regular";
  return n >= 600 ? "semibold" : n >= 500 ? "medium" : "regular";
}

export const FONTS = { ...UI_FONTS.Geist, mono: "GeistMono_400Regular" };
/** The loaded font for each Terminal font choice (Settings), used by the terminal and code in chat. */
export const MONO_FONTS = { "Geist Mono": "GeistMono_400Regular", "JetBrains Mono": "JetBrainsMono_400Regular" } as const;

export function themeFor(name: ColorTheme, appFont: UiFont = "Geist", chatFont: ChatFont = "default"): Theme {
  const t = themes.themes[name] ?? themes.themes.mono;
  const c = t.colors;
  const eink = name === "eink";
  return {
    name,
    eink,
    c: {
      ...c,
      // E Ink: core's bar colours must stay black (its black accent would read as Monochrome, whose bars are light grays)
      ...(eink ? { family: "eink" } : {}),
      // E Ink's panel shows few grays well: black lines, and #aaa for separators that say nothing
      tree: eink ? c.foreground : mix(c.idle, c.background, 0.55),
      lineSoft: eink ? "#aaaaaa" : mix(c.border, c.background, 0.5),
      codeBg: t.app.codeBg,
      codeFg: t.app.codeFg,
      onAccent: t.app.onAccent,
      barLow: t.app.barLow,
      barHigh: t.app.barHigh,
    },
    ansi: t.ansi,
    cursor: t.cursor,
    tintPrograms: t.app.tintPrograms,
    harness: themes.harnessColors,
    font: { ...(UI_FONTS[appFont] ?? UI_FONTS.Geist), mono: FONTS.mono },
    chatFont: UI_FONTS[chatFont === "default" ? appFont : chatFont] ?? UI_FONTS.Geist,
  };
}

const ThemeContext = createContext<Theme>(themeFor("mono"));

/** Provides the theme `name` and the app and chat fonts (from settings); switching one re-renders consumers without remounting anything. */
export function ThemeProvider({ name, font = "Geist", chatFont = "default", children }: { name: ColorTheme; font?: UiFont; chatFont?: ChatFont; children: ReactNode }) {
  const theme = useMemo(() => themeFor(name, font, chatFont), [name, font, chatFont]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * Draws `children` in the chat font: inside, the theme's font is the chat's, so their text (modals too), links and
 * diagrams use it. The chat screen wraps everything under its header in it; code keeps its monospace font.
 */
export function InChatFont({ children }: { children: ReactNode }) {
  const t = useTheme();
  const theme = useMemo(() => ({ ...t, font: { ...t.chatFont, mono: t.font.mono } }), [t]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
