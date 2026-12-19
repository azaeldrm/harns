import { create } from "zustand";
import type { Quota, Service, Slots } from "@/services/usage";

/** Kept fresh tokens per day and machine, as core's keepActivity produces for activityView. */
export type ActivityDays = Record<string, number | Record<string, number>>;

/** Token usage per machine (up to a year of day slots), when it was read, each service's quota, and the activity chart's kept days. */
type UsageState = {
  byMachine: Record<string, Slots>;
  at: number | null;
  errors: Record<string, string>;
  quota: Partial<Record<Service, Quota>>;
  activity: ActivityDays | null;
  set(p: Partial<Omit<UsageState, "set">>): void;
};
export const useUsage = create<UsageState>((set) => ({ byMachine: {}, at: null, errors: {}, quota: {}, activity: null, set: (p) => set(p) }));
