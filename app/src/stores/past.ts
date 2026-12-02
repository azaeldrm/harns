import { create } from "zustand";
import type { KeptPast } from "@/services/past-sessions";

/** Past sessions in memory: every machine's kept list, which terminal started which, and which machines are reading. */
type PastStoreState = { kept: KeptPast; links: Record<string, any>; reading: Record<string, boolean>; set(p: Partial<Omit<PastStoreState, "set">>): void };
export const usePast = create<PastStoreState>((set) => ({ kept: {}, links: {}, reading: {}, set: (p) => set(p) }));
