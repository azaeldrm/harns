import { memoryBacking } from "@/storage/backing";
import { createMachinesStore, THIS_PHONE, type Machine } from "./machines";

const m = (id: string): Machine => ({ id, name: id, user: "amber", hostKey: { alg: "ssh-ed25519", key: "AAAA", sha256: "SHA256:x" }, hcPath: "~/.local/bin/hc", addedMs: 1 });

describe("machines store", () => {
  it("persists added machines and their order", () => {
    const b = memoryBacking();
    const s = createMachinesStore(b).getState();
    s.add(m("hilltop")); s.add(m("hilltop-compute")); s.add(m("hilltop-media"));
    s.move("hilltop-media", -1);
    expect(createMachinesStore(b).getState().machines.map((x) => x.id)).toEqual(["hilltop", "hilltop-media", "hilltop-compute"]);
  });
  it("forget removes the machine and its link state", () => {
    const store = createMachinesStore(memoryBacking());
    store.getState().add(m("hilltop"));
    store.getState().setState("hilltop", "connected");
    store.getState().forget("hilltop");
    expect(store.getState().machines).toEqual([]);
    expect(store.getState().states.hilltop).toBeUndefined();
  });
  it("re-pin replaces only that machine's host key", () => {
    const store = createMachinesStore(memoryBacking());
    store.getState().add(m("hilltop")); store.getState().add(m("hilltop-media"));
    store.getState().repin("hilltop", { alg: "ssh-ed25519", key: "BBBB", sha256: "SHA256:y" });
    expect(store.getState().machines.map((x) => x.hostKey.key)).toEqual(["BBBB", "AAAA"]);
  });
  it("lists This phone in builds with its tools, where the person put it, and in no other", () => {
    const b = memoryBacking();
    createMachinesStore(b).getState().add(m("hilltop"));
    const ids = (phone: boolean) => createMachinesStore(b, phone).getState().machines.map((x) => x.id);
    expect(ids(true)).toEqual(["hilltop", THIS_PHONE.id]);
    createMachinesStore(b, true).getState().move(THIS_PHONE.id, -1);
    expect(ids(true)).toEqual([THIS_PHONE.id, "hilltop"]);
    expect(ids(false)).toEqual(["hilltop"]);
  });
});
