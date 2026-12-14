/** `#rrggbb` as [r, g, b]; black for anything else. */
const rgb = c => {
  const m = /^#?([0-9a-f]{6})/i.exec(String(c ?? ""));
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A colour `f` (0..1) of the way from `a` to `b`, both `#rrggbb`. */
const mix = (a, b, f) => {
  const [x, y] = [rgb(a), rgb(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, "0")).join("");
};

/**
 * Colour `a` laid over `b` at `share` (0..1), as one solid colour, both `#rrggbb`: the blend the desktop's tree lines
 * and input highlight and the phone's theme use. `b` when either isn't a 6-digit hex.
 */
export const overlay = (a, b, share) => {
  const hex = c => /^#[0-9a-f]{6}/i.test(c ?? "");
  return hex(a) && hex(b) ? mix(b, a, share) : b;
};

/** The accent of harns's logo theme, which marks a theme as the logo's. */
const LOGO_TEAL = "#5ccfcb";

/**
 * What each family of theme colours that a theme file can't hold: `range`, the stops a bar passes through from empty
 * to full (or from calm to urgent), evenly spaced; `calm`, when given, the share up to which the range keeps to its
 * calm stops, its last stop (an alarm) blended in only past it: Monochrome climbs through grays to its whitest white
 * and turns red only in the last stretch. `series`, a chart's colours, or null to keep each series' own; `backdrop`,
 * the chat scenes' highlights (null entries take the theme's accent and done); `brand`, whether program icons show
 * their own colours rather than one tint. `eink` is the phone's E Ink theme: bars black from empty to full, since a light
 * gray doesn't show on its screen.
 */
const FAMILIES = {
  eink: {
    range: ["#000000", "#000000"], series: ["#000000", "#555555", "#aaaaaa", "#000000"], backdrop: [null, null, null, null], brand: false,
  },
  harns: {
    range: ["#5ccfcb", "#b2dec8", "#f8c55e", "#ffa422"], series: ["#05b9c5", "#72cabf", "#f8c55e", "#ffa422"],
    backdrop: [null, "#72cabf", "#f8c55e", "#ffa422"], brand: false,
  },
  mono: {
    range: ["#9a9fa2", "#b4b8ba", "#c8cccd", "#dadcdd", "#eceeef", "#d88179"], calm: 0.85, series: ["#eceeef", "#b9bdbf", "#8a9093", "#5f6569"],
    backdrop: [null, "#9a9fa2", "#dededb", "#71777b"], brand: false,
  },
  lively: {
    range: ["#6cc48a", "#e9aa35", "#e8823a", "#d88179"], series: null,
    backdrop: [null, null, "#d88179", "#8eafc2"], brand: true,
  },
};

/** Whether theme `t` is monochrome: its accent is a gray, its channels within a few steps of each other. */
export function monochrome(t) {
  const [r, g, b] = rgb(t?.accent);
  return Boolean(t?.accent) && Math.max(r, g, b) - Math.min(r, g, b) <= 12;
}

/**
 * The family theme `t` belongs to: the one it names (`t.family`: the phone's E Ink), else "harns" (the logo's teal
 * accent), "mono" (a gray accent) or "lively" (any other, herdr's own themes included, so a mod used outside harns keeps
 * its colours).
 */
export function family(t) {
  if (FAMILIES[t?.family]) return t.family;
  if (String(t?.accent ?? "").toLowerCase() === LOGO_TEAL) return "harns";
  return monochrome(t) ? "mono" : "lively";
}

/** `#rrggbb` in OKLab, where equal distances look equally different: [lightness, green to red, blue to yellow]. */
const oklab = c => {
  const [r, g, b] = rgb(c).map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};

/** How different two colours look: 0 the same, 1 black against white. */
export const difference = (a, b) => {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]));
};

/** The least `difference` at which two marks a few pixels tall read as two colours. */
const APART = 0.07;

/**
 * The three colours a desktop palette's meters go through, [healthy, warning, critical], each at least APART from the
 * others and from the background. They are the palette's accent, yellow and red unless that can't work: some palettes
 * have an accent that is their red (Hollowfall), a yellow beside their accent (Asclepius), or a red that is a gray or a
 * green and fainter than the accent (Solitude, Hackerman). Then the next of its own colours stands in, the alarm moving
 * last; its foreground is the alarm where it has no red worth the name. Its green is never asked for.
 */
function meterStops({ background, foreground, accent, ansi1: red, ansi3: yellow, ansi5: magenta, ansi9: brightRed, ansi11: brightYellow }) {
  const apart = (...colors) => colors.every((c, i) => colors.slice(i + 1).every(other => difference(c, other) >= APART));
  const [, redness] = oklab(red);
  const alarms = redness >= 0.05 ? [red, brightRed, foreground] : [foreground, red];
  for (const crit of alarms.filter(Boolean)) {
    for (const healthy of [accent, foreground].filter(Boolean)) {
      for (const warn of [yellow, mix(healthy, crit, 0.5), brightYellow, magenta].filter(Boolean)) {
        if (apart(background, healthy, warn, crit)) return [healthy, warn, crit];
      }
    }
  }
  return [accent, yellow, red];
}

/** `colors` with those that look like an earlier one moved to the end, so the first few of a chart tell apart. */
function distinctFirst(colors) {
  const first = [], rest = [];
  for (const c of colors) (first.every(other => difference(c, other) >= APART) ? first : rest).push(c);
  return [...first, ...rest];
}

/** What withOmarchyColors works out from a palette, kept for the last one: every view asks on every redraw. */
let worked = { key: null, colors: null };

function omarchyColorsOf(t) {
  const { background, foreground, accent, ansi1: red, ansi3: yellow, ansi4: blue, ansi5: magenta, ansi6: cyan } = t;
  const key = [background, foreground, accent, red, yellow, blue, magenta, cyan, t.ansi9, t.ansi11].join();
  if (worked.key !== key) {
    const [healthy, warn, crit] = meterStops(t);
    worked = { key, colors: {
      range: [healthy, healthy, warn, crit],
      series: distinctFirst([accent, cyan, blue, magenta, yellow, red, foreground]),
      backdrop: [accent, cyan, red, magenta],
      brand: false,
    } };
  }
  return worked.colors;
}

/**
 * Theme `t` with the colours harns draws from the active desktop palette, when following Omarchy: its accent for what
 * is harns's own (agents at work, the logo, a healthy meter), and its green only for "done", as terminals use it.
 */
export function withOmarchyColors(t) {
  const omarchyColors = omarchyColorsOf(t);
  return { ...t, selected: t.selection ?? t.selected, working: t.accent, blocked: omarchyColors.range.at(-1), done: t.ansi2, omarchyColors };
}

const colorsFor = t => t?.omarchyColors ?? FAMILIES[family(t)];

/** The colour `f` (0..1) of the way along `stops`, evenly spaced, blended between the two around it. */
const along = (stops, f) => {
  const at = Math.min(stops.length - 1, f * (stops.length - 1));
  const i = Math.min(stops.length - 2, Math.floor(at));
  return mix(stops[i], stops[i + 1], at - i);
};

/**
 * The colour at `share` (0 empty or calm, 1 full or urgent) along theme `t`'s range, blended between its stops; past
 * its family's `calm` share, from its last calm stop towards the alarm.
 */
export function rangeColor(t, share) {
  const { range: stops, calm = 1 } = colorsFor(t);
  const s = Math.min(1, Math.max(0, Number(share) || 0));
  if (calm >= 1) return along(stops, s);
  return s <= calm ? along(stops.slice(0, -1), s / calm) : mix(stops[stops.length - 2], stops[stops.length - 1], (s - calm) / (1 - calm));
}

/** The share of theme `t`'s range before any alarm shows: 1 when its whole range is one scale (harns, Lively). */
export const rangeCalm = t => colorsFor(t).calm ?? 1;

/**
 * The colour a bar filled with the share `left` (0..100) shows for theme `t`: full is its calm end (Monochrome's white)
 * or, where its whole range is one scale, its start, and it keeps that colour down to half left before moving steadily
 * to the alarm, fully there by 10% left.
 */
export function remainingColor(t, left) {
  const calm = rangeCalm(t);
  const full = calm >= 1 ? 0 : calm;
  const share = Math.min(100, Math.max(0, Number(left) || 0));
  const urgency = Math.max(0, Math.min(1, (50 - share) / 40));
  return rangeColor(t, full + urgency * (1 - full));
}

/** The theme's brightest mark for `t`: Monochrome's whitest white (its working), else its accent. */
export const brightest = t => !t?.omarchyColors && family(t) === "mono" ? t?.working ?? t?.accent : t?.accent;

/**
 * The colours of marks past a limit, for theme `t`: `warn` (getting full), `crit` (nearly full, or an agent asking),
 * `healthy` (plenty left) and `done` (an agent finished), all from its range and its own done.
 */
export function alertColors(t) {
  const stops = colorsFor(t).range;
  return { warn: stops[stops.length - 2], crit: stops[stops.length - 1], healthy: stops[0], done: t?.done ?? stops[0] };
}

/**
 * The colour of a reading with nothing wrong, beside `alertColors`' warn and crit: the accent, unless theme `t` follows
 * a desktop palette whose accent is also its alarm.
 */
export const calmColor = t => t?.omarchyColors ? alertColors(t).healthy : t?.accent;

/** The colour series `i` of a chart draws in theme `t`: its family's, or the series' own `color` in Lively. */
export function seriesColor(t, color, i) {
  const series = colorsFor(t).series;
  return series ? series[i % series.length] : color;
}

/** The highlight colours the chat's backdrop scenes draw with, for theme `t`. */
export function backdropAccents(t) {
  const fallback = [t?.accent ?? "#e9aa35", t?.done ?? "#10a7a7"];
  return colorsFor(t).backdrop.map((c, i) => c ?? fallback[i] ?? fallback[0]);
}

/**
 * Whether program `p` (herdr's program entry) shows its icon in its own colours in theme `t`: only an agent's, and
 * only in Lively. Shells, Python and other programs keep one tint, their icons being shapes drawn to be tinted.
 */
export const brandIcons = (t, p) => colorsFor(t).brand && Boolean(p?.agent) && !isOpenCodeIcon(p.icon);

/** Herdr's stock OpenCode glyph uses currentColor and needs tinting even in brand colors. */
export const isOpenCodeIcon = icon => icon === "icons/opencode.svg";

/**
 * The palettes harns knows by name, matched by the colours that identify each, for what they change: `logo: "orb"` has
 * Monochrome's orbs for its logo, and `logoColors` are the panel logo's [back, front] colours in place of those from its
 * accent (logoEnds). A theme listed here can also have art of its own, in files named for its `id` (the layout's
 * theme-art.js). Every other theme, and whatever one leaves out, is harns's own: the bots and the panel logo.
 */
export const THEME_MARKS = [
  { id: "hollowfall", background: "#101112", accent: "#ed2928", green: "#2b785f", logoColors: ["#ed2928", "#2b785f"] },
  { id: "harns-monochrome", background: "#080a0b", accent: "#c4c8ca", green: "#6cc48a", logo: "orb" },
];

/** The entry of THEME_MARKS for palette `t`, or harns's own. */
export function themeMarks(t) {
  const is = (key, color) => String(t?.[key] ?? "").toLowerCase() === color;
  return THEME_MARKS.find(mark => is("background", mark.background) && is("accent", mark.accent) && is("ansi2", mark.green))
    ?? { id: "harns" };
}

/** How much of the accent is left in the logo's back panel, over the palette's background. */
const LOGO_BACK = 0.45;

/**
 * The logo's [back, front] panel colours under desktop palette `t`, the three between blended from them: the accent,
 * sinking towards the palette's background, or the pair a theme we made was given (THEME_MARKS).
 */
export function logoEnds(t) {
  return themeMarks(t).logoColors ?? [overlay(t.accent, t.background, LOGO_BACK), String(t.accent).toLowerCase()];
}
