import { create } from "zustand";

/** What a tablet's middle pane shows over the chat. */
export type Middle = "settings" | "stats";

/**
 * Transient UI state: the selected agent (on a tablet, the one in the chat pane), how many times one was opened there from
 * elsewhere (each opens it afresh, on its kept view), what a tablet shows over its chat and whether Past sessions covers
 * its machines, whether the chat has its window to itself (`alone`: Ctrl+B), and the machines folded on the tree (tap a machine; not kept, as the desktop). Selecting an agent brings
 * the chat back, and with none left the side panes.
 */
type UiStore = {
  selected?: string; select(key?: string): void;
  shows: number; show(key: string): void;
  middle: Middle | null; setMiddle(middle: Middle | null): void;
  past: boolean; setPast(open: boolean): void;
  alone: boolean; setAlone(alone: boolean): void;
  folded: Record<string, true>; toggleFold(machineId: string): void;
};
export const useUi = create<UiStore>((set) => ({
  select: (selected) => set({ selected, middle: null, ...(selected ? {} : { alone: false }) }),
  shows: 0,
  show: (selected) => set((s) => ({ selected, middle: null, shows: s.shows + 1 })),
  middle: null,
  setMiddle: (middle) => set({ middle }),
  past: false,
  setPast: (past) => set({ past }),
  alone: false,
  setAlone: (alone) => set({ alone }),
  folded: {},
  toggleFold: (id) => set((s) => {
    const { [id]: was, ...rest } = s.folded;
    return { folded: was ? rest : { ...rest, [id]: true } };
  }),
}));
