import { image } from "gpui-kit";
import { backdropScene } from "./backdrop-scenes.js";
import { SPRITES, played } from "./sprites.js";

/** Fills the background with a pre-rendered scene, dimmer behind a conversation. */
export function backdropImage(id, conversation = false) {
  const scene = backdropScene(id).id;
  const file = SPRITES ? `${scene}.webp` : `${scene}.still.webp`;
  return played(image(`mods/agent-chat/scenes/${file}`)).absolute().inset_0().size_full()
    .opacity(conversation ? 0.11 : 0.46);
}
