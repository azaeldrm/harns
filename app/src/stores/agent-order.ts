import { create, type StoreApi, type UseBoundStore } from "zustand";
import { moveTo, toTop, track } from "@harns/core/model/agent-order.js";
import { liveNodes, programOf } from "@harns/core/model/agents.js";
import { tree } from "@harns/core/model/terminals.js";
import type { TerminalsState } from "@/services/machine-service";
import { parseSessionKey, sessionKey } from "@/services/session-key";
import type { Backing } from "@/storage/backing";

export type ChangedEntry = { s: string; at: number };

export type AgentOrderStore = {
  order: string[];
  changed: Record<string, ChangedEntry>;
  trackMachines(byMachine: Record<string, TerminalsState>, now?: number): void;
  move(key: string, target: string, after: boolean, groupKeys?: string[]): void;
  toTop(key: string): void;
};

const ORDER_KEY = "agent.order";
const CHANGED_KEY = "agent.changed";

const machineOf = (key: string): string => parseSessionKey(key)?.machineId ?? "";

/**
 * Top-level agent order across machines, keyed by live session (`machine/address@created`) and persisted in MMKV.
 * Uses the same rules as the desktop sidebar (`core/model/agent-order.js`): new, blocked and finished agents rise to
 * the top, manual drag moves stay within one machine, and vanished entries are pruned after 30 days.
 */
export function createAgentOrderStore(backing: Backing): UseBoundStore<StoreApi<AgentOrderStore>> {
  let savedOrder: string[] = [];
  let savedChanged: Record<string, ChangedEntry> = {};
  try {
    const raw = JSON.parse(backing.getString(ORDER_KEY) ?? "[]");
    if (Array.isArray(raw)) savedOrder = raw.filter((x): x is string => typeof x === "string");
  } catch { savedOrder = []; }
  try {
    const raw = JSON.parse(backing.getString(CHANGED_KEY) ?? "{}");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) savedChanged = raw as Record<string, ChangedEntry>;
  } catch { savedChanged = {}; }

  return create<AgentOrderStore>((set, get) => ({
    order: savedOrder,
    changed: savedChanged,
    trackMachines: (byMachine, now = Date.now()) => {
      const items: { key: string; status: string }[] = [];
      for (const [machineId, state] of Object.entries(byMachine)) {
        if (!state?.terminals) continue;
        for (const node of liveNodes(tree(state))) {
          const t = node.terminal;
          if (!programOf(t)) continue;
          items.push({
            key: sessionKey(machineId, t.address, t.created_ms),
            status: t.status?.state ?? "idle",
          });
        }
      }
      const { order, changed } = get();
      const next = track(order, changed, items, now);
      if (!next.orderChanged && !next.changedDirty) return;
      if (next.orderChanged) backing.set(ORDER_KEY, JSON.stringify(next.order));
      if (next.changedDirty) backing.set(CHANGED_KEY, JSON.stringify(next.changed));
      set({ order: next.order, changed: next.changed });
    },
    move: (key, target, after, groupKeys) => {
      const current = get().order;
      let base = current;
      if (groupKeys?.length) {
        const missing = groupKeys.filter((k) => !base.includes(k));
        if (missing.length) base = [...base, ...missing];
      }
      const next = moveTo(base, key, target, after, machineOf);
      if (next === base && base === current) return;
      if (next.length === current.length && next.every((k, i) => k === current[i])) return;
      backing.set(ORDER_KEY, JSON.stringify(next));
      set({ order: next });
    },
    toTop: (key) => {
      const current = get().order;
      const next = toTop(current, key);
      if (next === current) return;
      backing.set(ORDER_KEY, JSON.stringify(next));
      set({ order: next });
    },
  }));
}
