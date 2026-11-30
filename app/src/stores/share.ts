import { create } from "zustand";
import type { Shared } from "harns-share";

/** A share from another app waiting for its agent to be picked (the share sheet shows while it's set). */
type ShareStore = { pending: Shared | null; set(s: Shared | null): void };
export const useShare = create<ShareStore>((set) => ({ pending: null, set: (pending) => set({ pending }) }));
