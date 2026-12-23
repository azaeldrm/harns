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
  it("moveTo reorders any machine to a target index, persists it, and ignores no-ops", () => {
    const b = memoryBacking();
    const store = createMachinesStore(b, true);
    store.getState().add(m("hilltop"));
    store.getState().add(m("hilltop-compute"));
    store.getState().add(m("hilltop-media"));
    const ids = () => store.getState().machines.map((x) => x.id);
    expect(ids()).toEqual([THIS_PHONE.id, "hilltop", "hilltop-compute", "hilltop-media"]);

    // move down across several slots
    store.getState().moveTo(THIS_PHONE.id, 2);
    expect(ids()).toEqual(["hilltop", "hilltop-compute", THIS_PHONE.id, "hilltop-media"]);
    expect(createMachinesStore(b, true).getState().machines.map((x) => x.id)).toEqual(ids());

    // move up to the top
    store.getState().moveTo("hilltop-media", 0);
    expect(ids()).toEqual(["hilltop-media", "hilltop", "hilltop-compute", THIS_PHONE.id]);

    // out-of-range targets clamp to the ends
    store.getState().moveTo(THIS_PHONE.id, -5);
    expect(ids()).toEqual([THIS_PHONE.id, "hilltop-media", "hilltop", "hilltop-compute"]);
    store.getState().moveTo(THIS_PHONE.id, 99);
    expect(ids()).toEqual(["hilltop-media", "hilltop", "hilltop-compute", THIS_PHONE.id]);

    // same index, unknown id, and non-finite targets are no-ops
    const before = store.getState().machines;
    store.getState().moveTo("hilltop", 1);
    store.getState().moveTo("unknown", 0);
    store.getState().moveTo("hilltop", Number.NaN);
    expect(store.getState().machines).toBe(before);

    // step arrows (move) keep working on the same stored order
    store.getState().move("hilltop-compute", -1);
    expect(ids()).toEqual(["hilltop-media", "hilltop-compute", "hilltop", THIS_PHONE.id]);
    expect(createMachinesStore(b, true).getState().machines.map((x) => x.id)).toEqual(ids());
  });
});
