import { create } from "zustand";

/** Transient UI state: the selected agent, and the machines folded on the tree (tap a machine; not kept, as the desktop). */
type UiStore = { selected?: string; select(key?: string): void; folded: Record<string, true>; toggleFold(machineId: string): void };
export const useUi = create<UiStore>((set) => ({
  select: (selected) => set({ selected }),
  folded: {},
  toggleFold: (id) => set((s) => {
    const { [id]: was, ...rest } = s.folded;
    return { folded: was ? rest : { ...rest, [id]: true } };
  }),
}));
