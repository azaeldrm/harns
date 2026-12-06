import { create } from "zustand";
import type { TerminalsState } from "@/services/machine-service";

/** A title an agent's harness keeps with its conversation (the reader's meta.title), and when its terminal started. */
export type Logged = { title: string; createdMs: number };

/**
 * Each linked machine's terminals as its hc reports them (filled by MachineService), each agent with the title its
 * harness logged (`loggedTitle`, what core's agentView names it by when its terminal sets none) when one was read for
 * that terminal: hc reuses addresses, so a title read for an earlier terminal at an address isn't given to the next.
 */
type TerminalsStore = {
  byMachine: Record<string, TerminalsState>;
  logged: Record<string, Record<string, Logged>>;
  set(machineId: string, state: TerminalsState): void;
  setLogged(machineId: string, titles: Record<string, Logged>): void;
  drop(machineId: string): void;
};

/** `state` with each terminal's logged title from `titles` (new objects only for the terminals whose title changes). */
export function withLogged(state: TerminalsState, titles: Record<string, Logged> | undefined): TerminalsState {
  let changed = false;
  const terminals: Record<string, any> = {};
  for (const [address, t] of Object.entries(state?.terminals ?? {})) {
    const l = titles?.[address];
    const title = l && l.createdMs === t?.created_ms ? l.title : undefined;
    if (title !== t?.loggedTitle) { changed = true; terminals[address] = title ? { ...t, loggedTitle: title } : (({ loggedTitle: _, ...rest }) => rest)(t); }
    else terminals[address] = t;
  }
  return changed ? { ...state, terminals } : state;
}

export const useTerminals = create<TerminalsStore>((set) => ({
  byMachine: {},
  logged: {},
  set: (machineId, state) => set((s) => ({ byMachine: { ...s.byMachine, [machineId]: withLogged(state, s.logged[machineId]) } })),
  setLogged: (machineId, titles) => set((s) => {
    const logged = { ...s.logged, [machineId]: titles }, now = s.byMachine[machineId], next = now && withLogged(now, titles);
    // the tree re-renders only when a title it shows changed
    return next && next !== now ? { logged, byMachine: { ...s.byMachine, [machineId]: next } } : { logged };
  }),
  drop: (machineId) => set((s) => {
    const { [machineId]: _, ...rest } = s.byMachine, { [machineId]: __, ...kept } = s.logged;
    return { byMachine: rest, logged: kept };
  }),
}));
