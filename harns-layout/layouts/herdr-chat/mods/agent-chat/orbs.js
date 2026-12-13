import { image } from "gpui-kit";
import { SPRITES, played } from "./sprites.js";

export { orbsOn, workState } from "./orb-states.js";

/** Shows an orb on Herdr's native animation clock, or a still frame on versions without sprite playback. */
export function orb(mod, state, size = 20) {
  const clip = `mods/${mod}/orbs/${state}-${size}`;
  return played(image(SPRITES ? `${clip}.webp` : `${clip}.still.webp`)).size(size).min_w(size).flex_none();
}
