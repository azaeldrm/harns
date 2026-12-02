import { create } from "zustand";
import type { TerminalsState } from "@/services/machine-service";

/** Each linked machine's terminals as its hc reports them (filled by MachineService). */
type TerminalsStore = { byMachine: Record<string, TerminalsState>; set(machineId: string, state: TerminalsState): void; drop(machineId: string): void };

export const useTerminals = create<TerminalsStore>((set) => ({
  byMachine: {},
  set: (machineId, state) => set((s) => ({ byMachine: { ...s.byMachine, [machineId]: state } })),
  drop: (machineId) => set((s) => { const { [machineId]: _, ...rest } = s.byMachine; return { byMachine: rest }; }),
}));
