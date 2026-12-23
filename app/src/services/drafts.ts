import { mmkvBacking } from "@/storage/mmkv";
import { Kept } from "@/storage/kept";

/** What's typed but not sent, per session (`machine/address@created`). */
export const drafts = new Kept<string>("drafts", 200, mmkvBacking());
