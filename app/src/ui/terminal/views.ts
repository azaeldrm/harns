import { Kept } from "@/storage/kept";
import { mmkvBacking } from "@/storage/mmkv";

/** Each session's last view (chat or terminal), kept across launches: the chat screen opens on it. */
export const views = new Kept<"chat" | "terminal">("session.views", 200, mmkvBacking());
