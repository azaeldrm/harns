import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Heard } from "harns-voice";
import type { Backing } from "@/storage/backing";

/** How the last on-phone dictation went, to compare the models (Settings › Voice input): never what was said. */
export type LastDictation = Omit<Heard, "text" | "fellBack"> & { fellBack?: boolean };
export type DictationStore = { last: LastDictation | null; heard(h: Heard): void };
const KEY = "lastDictation";

/** The last dictation's numbers, kept on the phone in `backing`. */
export function createDictationStore(backing: Backing): UseBoundStore<StoreApi<DictationStore>> {
  let last: LastDictation | null = null;
  try { last = JSON.parse(backing.getString(KEY) ?? "null"); } catch { /* unreadable: as if there were none */ }
  return create<DictationStore>((set) => ({
    last,
    heard({ model, audioMs, ms, waitMs, fellBack }) {
      const next: LastDictation = { model, audioMs, ms, waitMs, fellBack: Boolean(fellBack) };
      set({ last: next });
      backing.set(KEY, JSON.stringify(next));
    },
  }));
}
