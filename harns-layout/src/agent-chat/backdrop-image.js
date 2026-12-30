import { image } from "gpui-kit";
import { backdropScene } from "./backdrop-scenes.js";
import { SPRITES, played } from "./sprites.js";

/** The scenes' own size in px (the rendered clips and stills): square, so covering a landscape pane keeps their scale. */
export const SCENE_W = 480, SCENE_H = 480;

/**
 * Where a SCENE_W × SCENE_H scene sits in a pane `w` × `h` px to cover it, keeping its proportions: scaled up to the
 * larger of the two fits and centred, so any overflow is even on both sides. Null for a pane without a size.
 */
export function coverRect(w, h) {
  if (!(w > 0) || !(h > 0)) return null;
  const scale = Math.max(w / SCENE_W, h / SCENE_H);
  return { left: (w - SCENE_W * scale) / 2, top: (h - SCENE_H * scale) / 2, w: SCENE_W * scale, h: SCENE_H * scale };
}

/**
 * Fills the background with a pre-rendered scene, dimmer behind a conversation. Given the pane's `w` × `h` px it is
 * scaled to cover the whole pane (the overflow clipped by the pane), reaching its top and bottom; without a size it
 * fits inside.
 */
export function backdropImage(id, conversation = false, w = 0, h = 0) {
  const scene = backdropScene(id).id;
  const file = SPRITES ? `${scene}.webp` : `${scene}.still.webp`;
  const el = played(image(`mods/agent-chat/scenes/${file}`)).absolute();
  const rect = coverRect(w, h);
  return (rect ? el.left(rect.left).top(rect.top).w(rect.w).h(rect.h) : el.inset_0().size_full())
    .opacity(conversation ? 0.11 : 0.46);
}
