import { HarnsPhone } from "harns-phone";
import { mmkvBacking } from "@/storage/mmkv";
import { createAgentOrderStore } from "./agent-order";
import { createDictationStore } from "./dictation";
import { createMachinesStore } from "./machines";
import { createSettingsStore } from "./settings";
import { useTerminals } from "./terminals";

/** The app's settings, saved machines, agent order and last dictation's numbers, persisted in MMKV. */
export const useSettings = createSettingsStore(mmkvBacking());
export const useMachines = createMachinesStore(mmkvBacking(), HarnsPhone.hasToolset());
export const useDictation = createDictationStore(mmkvBacking());
export const useAgentOrder = createAgentOrderStore(mmkvBacking());
export { useTerminals } from "./terminals";
export { useSessions } from "./sessions";
export { useUi } from "./ui";

// Track live agent state transitions whenever hc updates the terminal store, even when the Machines tab isn't open.
useTerminals.subscribe((s) => useAgentOrder.getState().trackMachines(s.byMachine));
