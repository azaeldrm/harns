import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Heard, LastDictation } from "roar";
import type { Backing } from "@/storage/backing";
import { mapVoiceEngine } from "./settings";

export type { LastDictation };
export type DictationStore = { last: LastDictation | null; heard(h: Heard): void };
const KEY = "lastDictation";

/** The last dictation's numbers, kept on the phone in `backing`. */
export function createDictationStore(backing: Backing): UseBoundStore<StoreApi<DictationStore>> {
  let last: LastDictation | null = null;
  try {
    const parsed = JSON.parse(backing.getString(KEY) ?? "null");
    const model = parsed && mapVoiceEngine(parsed.model);
    if (model) {
      const { fallbackModel: _drop, ...rest } = parsed;
      last = { ...rest, model };
      if (parsed.model !== model || "fallbackModel" in parsed) {
        backing.set(KEY, JSON.stringify(last));
      }
    }
  } catch { /* unreadable: as if there were none */ }
  return create<DictationStore>((set) => ({
    last,
    heard({ model, audioMs, ms, waitMs, fellBack, processor }) {
      const next: LastDictation = { model, audioMs, ms, waitMs, fellBack: Boolean(fellBack), processor };
      set({ last: next });
      backing.set(KEY, JSON.stringify(next));
    },
  }));
}
