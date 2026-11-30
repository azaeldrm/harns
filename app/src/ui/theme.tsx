import { createContext, useContext, useMemo, type ReactNode } from "react";
import themes from "@harns/core/tokens/themes.json";
import type { ColorTheme } from "@/stores/settings";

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
  font: { ui: string; uiMedium: string; uiSemibold: string; mono: string };
};

/** `a` mixed into `b`, `share` of a (0..1), for #rrggbb colours. */
export function mix(a: string, b: string, share: number): string {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return "#" + x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, "0")).join("");
}

export const FONTS = { ui: "Geist_400Regular", uiMedium: "Geist_500Medium", uiSemibold: "Geist_600SemiBold", mono: "GeistMono_400Regular" };
/** The loaded font for each Terminal font choice (Settings), used by the terminal and code in chat. */
export const MONO_FONTS = { "Geist Mono": "GeistMono_400Regular", "JetBrains Mono": "JetBrainsMono_400Regular" } as const;

export function themeFor(name: ColorTheme): Theme {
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
    font: FONTS,
  };
}

const ThemeContext = createContext<Theme>(themeFor("mono"));

/** Provides the theme `name` (from settings); switching it re-renders consumers without remounting anything. */
export function ThemeProvider({ name, children }: { name: ColorTheme; children: ReactNode }) {
  const theme = useMemo(() => themeFor(name), [name]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
