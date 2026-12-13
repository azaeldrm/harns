import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Heard } from "harns-voice";
import type { Backing } from "@/storage/backing";
import { VOICE_ENGINES } from "./settings";

/** How the last on-phone dictation went, to compare the models (Settings › Speech to text): never what was said. */
export type LastDictation = Omit<Heard, "text" | "fellBack"> & { fellBack?: boolean };
export type DictationStore = { last: LastDictation | null; heard(h: Heard): void };
const KEY = "lastDictation";

/** The last dictation's numbers, kept on the phone in `backing`. */
export function createDictationStore(backing: Backing): UseBoundStore<StoreApi<DictationStore>> {
  let last: LastDictation | null = null;
  try {
    const parsed = JSON.parse(backing.getString(KEY) ?? "null");
    if (parsed && typeof parsed.model === "string" && (VOICE_ENGINES as readonly string[]).includes(parsed.model)) last = parsed;
  } catch { /* unreadable: as if there were none */ }
  return create<DictationStore>((set) => ({
    last,
    heard({ model, audioMs, ms, waitMs, fellBack, processor, fallbackModel }) {
      const next: LastDictation = { model, audioMs, ms, waitMs, fellBack: Boolean(fellBack), processor, ...(fallbackModel ? { fallbackModel } : {}) };
      set({ last: next });
      backing.set(KEY, JSON.stringify(next));
    },
  }));
}
