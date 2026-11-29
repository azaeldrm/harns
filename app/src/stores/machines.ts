import { create } from "zustand";

export type HostKey = { alg: string; sha256: string };
export type MachineState = "connecting" | "connected" | "offline" | "incompatible" | "needs-setup";

/** A machine the phone links to directly (no hub). `id` is the hc core id once known, else the name. */
export type Machine = {
  id: string;
  name: string;
  host: string;
  user: string;
  port: number;
  hostKey?: HostKey;
  addedMs: number;
};

type MachinesStore = {
  machines: Machine[];
  states: Record<string, MachineState>;
  setState(id: string, state: MachineState): void;
};

export const useMachines = create<MachinesStore>((set) => ({
  machines: [],
  states: {},
  setState: (id, state) => set((s) => ({ states: { ...s.states, [id]: state } })),
}));
