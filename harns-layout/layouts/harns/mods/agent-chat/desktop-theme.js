import { settings, theme as herdrTheme } from "herdr";
import { OMARCHY_THEME } from "./harns-colors.js";
import { withOmarchyColors } from "./tones.js";

/** Uses the desktop palette's ANSI colors for harns's meters, charts and status marks in Omarchy mode. */
export function theme() {
  const colors = herdrTheme();
  return settings().theme === OMARCHY_THEME ? withOmarchyColors(colors) : colors;
}
