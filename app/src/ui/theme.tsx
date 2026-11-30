import { createContext, useContext, useMemo, type ReactNode } from "react";
import themes from "@harns/core/tokens/themes.json";
import type { ColorTheme, UiFont } from "@/stores/settings";

type Colors = (typeof themes.themes.mono)["colors"];

/** One theme as the app uses it: the desktop's colours, the terminal palette, and the phone's own values. */
export type Theme = {
  name: ColorTheme;
  c: Colors & {
    /** The tree's lines: muted mixed into the background (55%), brighter than the desktop's for a phone screen. */
    tree: string;
    lineSoft: string;
    codeBg: string;
    codeFg: string;
    onAccent: string;
    barLow: string;
    barHigh: string;
    scene: string;
  };
  ansi: string[];
  cursor: string;
  tintPrograms: boolean;
  harness: Record<string, string>;
  font: UiFontSet & { mono: string };
};

/** `a` mixed into `b`, `share` of a (0..1), for #rrggbb colours. */
export function mix(a: string, b: string, share: number): string {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return "#" + x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, "0")).join("");
}

type Face = { fontFamily: string; fontWeight: "normal" | "bold" };
export type UiFontSet = { ui: string; uiMedium: string; uiSemibold: string; faces: Record<Level, Face> };
export type Level = "regular" | "medium" | "semibold";
const files = (regular: string, medium: string, semibold: string): UiFontSet => ({
  ui: regular, uiMedium: medium, uiSemibold: semibold,
  faces: { regular: { fontFamily: regular, fontWeight: "normal" }, medium: { fontFamily: medium, fontWeight: "normal" }, semibold: { fontFamily: semibold, fontWeight: "normal" } },
});
/**
 * The interface font for each Interface font choice (Settings), as the face for each weight the app uses. A bundled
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

export function themeFor(name: ColorTheme, uiFont: UiFont = "Geist"): Theme {
  const t = themes.themes[name] ?? themes.themes.mono;
  const c = t.colors;
  return {
    name,
    c: {
      ...c,
      tree: mix(c.idle, c.background, 0.55),
      lineSoft: mix(c.border, c.background, 0.5),
      codeBg: t.app.codeBg,
      codeFg: t.app.codeFg,
      onAccent: t.app.onAccent,
      barLow: t.app.barLow,
      barHigh: t.app.barHigh,
      scene: t.app.scene,
    },
    ansi: t.ansi,
    cursor: t.cursor,
    tintPrograms: t.app.tintPrograms,
    harness: themes.harnessColors,
    font: { ...(UI_FONTS[uiFont] ?? UI_FONTS.Geist), mono: FONTS.mono },
  };
}

const ThemeContext = createContext<Theme>(themeFor("mono"));

/** Provides the theme `name` and interface font (from settings); switching either re-renders consumers without remounting anything. */
export function ThemeProvider({ name, font = "Geist", children }: { name: ColorTheme; font?: UiFont; children: ReactNode }) {
  const theme = useMemo(() => themeFor(name, font), [name, font]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
