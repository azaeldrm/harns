import { mmkvBacking } from "@/storage/mmkv";
import { createMachinesStore } from "./machines";
import { createSettingsStore } from "./settings";

/** The app's settings and saved machines, persisted in MMKV. */
export const useSettings = createSettingsStore(mmkvBacking());
export const useMachines = createMachinesStore(mmkvBacking());
export { useTerminals } from "./terminals";
export { useSessions } from "./sessions";
export { useUi } from "./ui";
