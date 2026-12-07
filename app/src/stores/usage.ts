import { create } from "zustand";
import type { Quota, Service, Slots } from "@/services/usage";

/** Token usage per machine (quarter-hour slots or stored days), when it was read, and each service's quota (Claude, Codex, Antigravity). */
type UsageState = { byMachine: Record<string, Slots>; at: number | null; errors: Record<string, string>; quota: Partial<Record<Service, Quota>>; set(p: Partial<Omit<UsageState, "set">>): void };
export const useUsage = create<UsageState>((set) => ({ byMachine: {}, at: null, errors: {}, quota: {}, set: (p) => set(p) }));
