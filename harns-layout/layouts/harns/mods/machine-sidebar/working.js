import { div, image } from "gpui-kit";
import { SPRITES, played } from "./sprites.js";

/** The colours scripts/render-working.py drew the spinner in: what harns's themes show work in. */
export const RING_COLORS = ["#eceeef", "#f8c55e", "#e9aa35"];

/** The background it drew the veil in, which harns's themes share. */
export const VEIL_COLOR = "#080a0b";

const sameColor = (a, b) => String(a).toLowerCase() === b;

/**
 * The turning ring of something at work, 12 px across in a box of `size`, from `mod`'s folder. Where herdr has `sprite()`
 * and there's a clip in `color`, it's that clip, which turns without redrawing the view; else `drawn()`, the ring as an
 * svg of that size, turned by herdr, which redraws the window for each step.
 */
export function ring(mod, color, size, drawn) {
  const clip = SPRITES && RING_COLORS.find(c => sameColor(color, c));
  if (!clip) return drawn().size(size).flex_none().text_color(color).spin(900);
  return div().size(size).flex_none().flex().items_center().justify_center()
    .child(played(image(`mods/${mod}/working/ring-${clip.slice(1)}.webp`)).size(12).flex_none());
}

/**
 * Pulses a line of text `el`, up to 24 px tall and 780 wide, between 55% and full every 1.6 s. Over a plain `background`
 * the veil was drawn in, and where herdr has `sprite()`, the text stays as it is and a veil of that colour fades in and
 * out over it, which looks the same and redraws nothing. Elsewhere (`background` null: something moves behind the text)
 * the text itself fades, which redraws its view 30 times a second. The veil reaches 8 px past the line, which clips it,
 * as herdr blends a picture's edge with what's around it.
 */
export function pulsed(mod, el, background) {
  if (!SPRITES || !sameColor(background, VEIL_COLOR)) return el.loop("opacity", { from: 0.55, to: 1, period: 1600 });
  return el.relative().overflow_hidden()
    .child(played(image(`mods/${mod}/working/veil.webp`)).absolute().left(-8).top(-8).w(800).h(40));
}
