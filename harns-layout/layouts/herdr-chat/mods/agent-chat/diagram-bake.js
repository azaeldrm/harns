/**
 * Pele's SVG (https://github.com/obsidianmd/pele) made drawable where CSS variables aren't (herdr's SVG renderer,
 * react-native-svg): the theme's colours and the font families written in. Shared by the desktop's diagrams and the
 * Android app's.
 */

/** Label fonts as a list: Geist isn't a system font, so the renderer falls back through these. */
export const DIAGRAM_SANS = "Geist, 'Noto Sans', 'Liberation Sans', 'DejaVu Sans', 'Segoe UI', Arial, Helvetica, sans-serif";
export const DIAGRAM_MONO = "'JetBrains Mono', 'Noto Sans Mono', 'Liberation Mono', 'DejaVu Sans Mono', Consolas, Menlo, monospace";

/**
 * Pele's variables (bg, fg, muted, line, surface, surface-alt, border, accent, font, font-mono) from `colors`, each
 * falling back to Pele's own default; the short names its root defines (`--_fg`) resolved too.
 */
export function bake(svg, colors) {
  const short = {};
  svg = svg.replace(/--(_[a-z]+):var\(--pele-([a-z-]+),([^)]*)\);?/g, (_all, name, pele, fallback) => {
    short[name] = colors[pele] || fallback; return "";
  });
  svg = svg.replace(/var\(--(_[a-z]+)\)/g, (all, name) => short[name] ?? all);
  svg = svg.replace(/var\(--pele-([a-z0-9-]+),([^)]*)\)/g, (_all, pele, fallback) => colors[pele] || fallback);
  return svg.replace(/style="rx:([\d.]+)px"/g, 'rx="$1"')
    .replace(/font-family:var\(--pele-font,([^)]*)\)/g, (_all, fallback) => `font-family:${colors.font || fallback}`);
}
