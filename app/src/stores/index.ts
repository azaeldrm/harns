import { mmkvBacking } from "@/storage/mmkv";
import { createDictationStore } from "./dictation";
import { createMachinesStore } from "./machines";
import { createSettingsStore } from "./settings";

/** The app's settings, saved machines and last dictation's numbers, persisted in MMKV. */
export const useSettings = createSettingsStore(mmkvBacking());
export const useMachines = createMachinesStore(mmkvBacking());
export const useDictation = createDictationStore(mmkvBacking());
export { useTerminals } from "./terminals";
export { useSessions } from "./sessions";
export { useUi } from "./ui";
