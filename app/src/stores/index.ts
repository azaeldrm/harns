import { mmkvBacking } from "@/storage/mmkv";
import { createSettingsStore } from "./settings";

/** The app's settings, persisted in MMKV. */
export const useSettings = createSettingsStore(mmkvBacking());
export { useMachines } from "./machines";
export { useUi } from "./ui";
