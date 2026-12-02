import { create } from "zustand";
import type { Quota, Slots } from "@/services/usage";

/** Token usage per machine (quarter-hour slots or stored days), when it was read, and Claude Code / Codex quota. */
type UsageState = { byMachine: Record<string, Slots>; at: number | null; errors: Record<string, string>; quota: { Claude?: Quota; Codex?: Quota }; set(p: Partial<Omit<UsageState, "set">>): void };
export const useUsage = create<UsageState>((set) => ({ byMachine: {}, at: null, errors: {}, quota: {}, set: (p) => set(p) }));
