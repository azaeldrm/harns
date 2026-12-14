import { image } from "gpui-kit";
import { logoEnds, themeMarks } from "./tones.js";
import { orbsOn } from "./orb-states.js";
import { SPRITES, played } from "./sprites.js";
import { themeArt } from "./theme-art.js";
import { LOGO_COLORS, liveLogo, themedLogo } from "./live-logo.js";

/** Whether theme `t`'s logo is an orb: Monochrome's, and a palette whose own logo is one (THEME_MARKS). */
export const orbLogo = t => orbsOn(t) || themeMarks(t).logo === "orb";

/** Theme `t`'s own logo as `kind` ("logo" in the sidebar, "home" on Home), `size` px wide, else `fallback()`. */
const ownLogo = (t, kind, size, fallback) =>
  themeArt(t, kind, SPRITES ? ".webp" : ".still.webp", size, path => played(image(path)).size(size).flex_none(), fallback);

/** The harns logo's five panels, `size` px wide, drawn live in theme `t`'s colours: fading in and out, else bobbing. */
const panels = (t, size, fading) => liveLogo(t.omarchyColors ? themedLogo(...logoEnds(t)) : LOGO_COLORS, fading, size);

/**
 * Theme `t`'s logo in the sidebar, where it isn't an orb (orbLogo): its own art, else the panels in its colours, fading
 * while agents are `working`.
 */
export const logo = (t, working) => ownLogo(t, "logo", 28, () => panels(t, 28, working));

/** The same logo large, above Home's heading: the panels always fade there, as a bob is too small a move to see. */
export const homeLogo = t => ownLogo(t, "home", 112, () => panels(t, 64, true));
