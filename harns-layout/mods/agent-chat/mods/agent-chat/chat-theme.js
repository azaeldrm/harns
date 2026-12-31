import { theme as desktopTheme } from "./desktop-theme.js";
import { lookFor } from "./harness-looks.js";
import { target } from "./terminal.js";

/**
 * The chat's own palette: Claude Desktop's warm charcoal dark theme, with the active harness's accent on send,
 * working marks and selections. The rest of herdr keeps its theme; only the conversation takes this surface.
 * Accent and bubble tints live on each harness's `look`, so tabs read apart while the canvas stays consistent.
 */
const CHARCOAL = {
  background: "#262624",
  foreground: "#FAF9F5",
  muted: "#B0AEA5",
  dim: "#9A9890",
  surface: "#30302E",
  raised: "#353533",
  border: "#3D3D3A",
  input: "#50504C",
  hover: "#383836",
  popover: "#30302E",
  accent_foreground: "#141413",
  blocked: "#E08A62",
};
const DEFAULT_LOOK = { accent: "#2DA9B6", bubble: "#2F4646", selected: "#2F5457", done: "#3FB98D" };

let cached = { base: null, look: null, colors: null };

/** The desktop theme's palette with the chat's charcoal surface and the active harness's look over it. */
export function theme() {
  const base = desktopTheme();
  let look = DEFAULT_LOOK;
  try { look = lookFor(target()?.harness) ?? DEFAULT_LOOK; } catch {}
  if (cached.base === base && cached.look === look) return cached.colors;
  cached = {
    base, look,
    colors: {
      ...base,
      ...CHARCOAL,
      accent: look.accent,
      bubble: look.bubble,
      selected: look.selected,
      working: look.accent,
      done: look.done,
    },
  };
  return cached.colors;
}
