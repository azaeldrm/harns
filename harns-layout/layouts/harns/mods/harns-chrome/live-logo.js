import { div, svg } from "gpui-kit";
import { overlay } from "./tones.js";

/** The side of the logo's artwork (harness-logo.svg), in its own units. */
const SIDE = 811;

/** The logo's own colours: each panel, back to front, from its top left to its bottom right. */
export const LOGO_COLORS = [
  ["#5ccfcb", "#05b9c5"], ["#b2dec8", "#72cabf"], ["#dcdda9", "#c2d8b2"], ["#fbd892", "#f8c55e"], ["#ffa422", "#fdaa2c"],
];

/** A theme's colours for the logo: five panels blending from `back` to `front`, each a little darker at its bottom right. */
export const themedLogo = (back, front) => LOGO_COLORS.map((_, i) => {
  const color = overlay(front, back, i / 4);
  return [color, overlay("#000000", color, 0.12)];
});

/** The bob: each panel rises 18 units and back in 3 s, each 0.2 s after the one behind it. */
function bob(i, k) {
  return { period: 3000, delay: 2000 + i * 200, keyframes: [
    { at: 0, easing: "ease-in-out" }, { at: 0.5, y: -18 * k, easing: "ease-in-out" }, { at: 1 },
  ] };
}

/** The fade while agents work: in by 19%, held to 54%, out by 73%, then a pause; each panel 0.08 s after the last. */
function fade(i, k) {
  const away = { x: -60 * k, y: 40 * k, opacity: 0 };
  return { period: 2350, delay: i * 80, keyframes: [
    { at: 0, ...away, easing: [0.2, 0.8, 0.2, 1] }, { at: 0.19 }, { at: 0.54, easing: [0.8, 0, 0.8, 0.2] }, { at: 0.73, ...away },
  ] };
}

/**
 * A panel's second colour over the fade: only while the panel is nearly solid, since two layers fading together would
 * show a more solid panel where they overlap.
 */
const blendFade = i => ({ period: 2350, delay: i * 80, keyframes: [
  { at: 0.04, opacity: 0 }, { at: 0.12 }, { at: 0.54 }, { at: 0.63, opacity: 0 },
] });

/**
 * The logo in `colors`, `size` px wide, from harns-chrome's panels: bobbing, or fading in and out while agents work;
 * still on a herdr without `svg().animate()`.
 */
export function liveLogo(colors, working, size = 28) {
  const k = size / SIDE;
  const layer = (file, i, color, motion) => {
    const el = svg(`mods/harns-chrome/logo/${file}-${i}.svg`).absolute().left(0).top(0).size(size).text_color(color);
    return typeof el.animate === "function" ? el.animate(motion) : el;
  };
  return div().relative().size(size).flex_none().children(colors.flatMap(([from, to], i) => [
    layer("panel", i, from, working ? fade(i, k) : bob(i, k)), layer("blend", i, to, working ? blendFade(i) : bob(i, k)),
  ]));
}
