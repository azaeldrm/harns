import { memoryBacking } from "@/storage/backing";
import { createMachinesStore, type Machine } from "./machines";

const m = (id: string): Machine => ({ id, name: id, user: "azael", hostKey: { alg: "ssh-ed25519", key: "AAAA", sha256: "SHA256:x" }, hcPath: "~/.local/bin/hc", addedMs: 1 });

describe("machines store", () => {
  it("persists added machines and their order", () => {
    const b = memoryBacking();
    const s = createMachinesStore(b).getState();
    s.add(m("homelab")); s.add(m("homelab-compute")); s.add(m("homelab-media"));
    s.move("homelab-media", -1);
    expect(createMachinesStore(b).getState().machines.map((x) => x.id)).toEqual(["homelab", "homelab-media", "homelab-compute"]);
  });
  it("forget removes the machine and its link state", () => {
    const store = createMachinesStore(memoryBacking());
    store.getState().add(m("homelab"));
    store.getState().setState("homelab", "connected");
    store.getState().forget("homelab");
    expect(store.getState().machines).toEqual([]);
    expect(store.getState().states.homelab).toBeUndefined();
  });
  it("re-pin replaces only that machine's host key", () => {
    const store = createMachinesStore(memoryBacking());
    store.getState().add(m("homelab")); store.getState().add(m("homelab-media"));
    store.getState().repin("homelab", { alg: "ssh-ed25519", key: "BBBB", sha256: "SHA256:y" });
    expect(store.getState().machines.map((x) => x.hostKey.key)).toEqual(["BBBB", "AAAA"]);
  });
});
