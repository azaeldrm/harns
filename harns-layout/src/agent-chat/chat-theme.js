import { theme as desktopTheme } from "./desktop-theme.js";
import { target } from "./terminal.js";

/**
 * The chat's own palette: a warm paper canvas like the native desktop chat apps, with the active harness's accent
 * on send, working marks and selections. The rest of herdr keeps its theme; only the conversation takes this surface.
 * Accent and bubble tints live on each harness's `look`, so tabs read apart while the canvas stays consistent.
 */
const PAPER = {
  background: "#FAF8F3",
  foreground: "#1B2422",
  muted: "#55635F",
  dim: "#68746F",
  surface: "#FFFFFF",
  raised: "#F1EFE8",
  border: "#E3DFD5",
  input: "#D3CEC2",
  hover: "#EDEAE2",
  popover: "#FFFFFF",
  accent_foreground: "#FFFFFF",
  blocked: "#B85C2E",
};
const DEFAULT_LOOK = { accent: "#20808D", bubble: "#E7F2EF", selected: "#DCEDE9", done: "#1F8A63" };

let cached = { base: null, look: null, colors: null };

/** The desktop theme's palette with the chat's paper surface and the active harness's look over it. */
export function theme() {
  const base = desktopTheme();
  let look = DEFAULT_LOOK;
  try { look = target()?.harness?.look ?? DEFAULT_LOOK; } catch {}
  if (cached.base === base && cached.look === look) return cached.colors;
  cached = {
    base, look,
    colors: {
      ...base,
      ...PAPER,
      accent: look.accent,
      bubble: look.bubble,
      selected: look.selected,
      working: look.accent,
      done: look.done,
    },
  };
  return cached.colors;
}
