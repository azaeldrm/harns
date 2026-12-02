import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Backing } from "@/storage/backing";

export type HostKey = { alg: string; key: string; sha256: string };
export type MachineState = "connecting" | "connected" | "offline" | "incompatible" | "needs-setup";

/** A machine the phone links to directly (no hub). `id` is its name until hc's core id is known. */
export type Machine = {
  id: string;
  name: string;
  user: string;
  hostKey: HostKey;
  hcPath: string;
  coreId?: string;
  addedMs: number;
};

export type MachinesStore = {
  machines: Machine[];
  states: Record<string, { state: MachineState; detail?: string }>;
  add(m: Machine): void;
  forget(id: string): void;
  move(id: string, by: -1 | 1): void;
  repin(id: string, hostKey: HostKey): void;
  setCoreId(id: string, coreId: string): void;
  setState(id: string, state: MachineState, detail?: string): void;
};

const KEY = "machines";

/** Saved machines (name, user, pinned host key, hc path), in the person's order; link states are not persisted. */
export function createMachinesStore(backing: Backing): UseBoundStore<StoreApi<MachinesStore>> {
  let saved: Machine[] = [];
  try { saved = JSON.parse(backing.getString(KEY) ?? "[]"); } catch { saved = []; }
  return create<MachinesStore>((set, get) => {
    const save = (machines: Machine[]) => { backing.set(KEY, JSON.stringify(machines)); set({ machines }); };
    return {
      machines: saved,
      states: {},
      add: (m) => save([...get().machines.filter((x) => x.id !== m.id), m]),
      forget: (id) => { save(get().machines.filter((x) => x.id !== id)); const { [id]: _, ...rest } = get().states; set({ states: rest }); },
      move: (id, by) => {
        const list = [...get().machines];
        const i = list.findIndex((x) => x.id === id), j = i + by;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        save(list);
      },
      repin: (id, hostKey) => save(get().machines.map((x) => (x.id === id ? { ...x, hostKey } : x))),
      setCoreId: (id, coreId) => save(get().machines.map((x) => (x.id === id ? { ...x, coreId } : x))),
      setState: (id, state, detail) => set((s) => ({ states: { ...s.states, [id]: { state, detail } } })),
    };
  });
}
