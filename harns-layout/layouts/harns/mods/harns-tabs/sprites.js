import { image } from "gpui-kit";

/**
 * Whether this herdr plays an animated picture natively (`image(src).sprite()`): on a clock all views share, without
 * redrawing the view it's in.
 */
export const SPRITES = typeof image("").sprite === "function";

/** An animated picture, played natively where herdr can, so a redraw of its view doesn't start it over. */
export const played = el => SPRITES ? el.sprite() : el;
