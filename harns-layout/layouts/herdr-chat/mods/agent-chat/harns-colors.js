/** The shared state key holding which colours harns wears. */
export const COLORS_KEY = "harness.colors";

/** The theme file Omarchy publishes and Herdr reloads on each desktop theme change. */
export const OMARCHY_THEME = "omarchy";

/** Each colour choice and the theme file (`themes/<name>.json`) that gives it. */
export const COLOR_THEMES = { harns: "harness-color", mono: "harness", lively: "harness-lively", omarchy: OMARCHY_THEME };

/** The colour choice kept in shared state, `stored`; until one is made, Omarchy where Herdr has its palette, else Monochrome. */
export const colorChoice = (stored, omarchyAvailable = false) =>
  Object.hasOwn(COLOR_THEMES, stored) ? stored : omarchyAvailable ? OMARCHY_THEME : "mono";

/**
 * Restores the choice (colorChoice) over a bundled harns theme, leaving a theme picked in Herdr alone.
 * Omarchy is restored only when Herdr can load the generated palette.
 */
export function themeToApply(stored, current, omarchyAvailable = false) {
  const wanted = COLOR_THEMES[colorChoice(stored, omarchyAvailable)];
  if (wanted === OMARCHY_THEME && !omarchyAvailable) return null;
  return current !== OMARCHY_THEME && Object.values(COLOR_THEMES).includes(current) && current !== wanted ? wanted : null;
}

/**
 * Pins the generated theme in both appearances when entering Omarchy mode, and clears that
 * pin when leaving. Herdr's theme picker only changes the slot matching a theme's lightness.
 */
export function applyColorTheme(run, layout, name) {
  if (name === OMARCHY_THEME || layout?.theme === OMARCHY_THEME) {
    if (layout) run("layout.set", { layout: { ...layout, theme: name } });
  } else {
    run("app.theme", { name });
  }
}
