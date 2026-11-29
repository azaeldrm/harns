import { create } from "zustand";

/** Transient UI state: which sheet is open, the selected agent. */
type UiStore = { selected?: string; select(key?: string): void };
export const useUi = create<UiStore>((set) => ({ select: (selected) => set({ selected }) }));
