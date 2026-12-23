import { openSettings, type Values } from "./sealed";

type Which = "plain" | "encrypted";

/** Two stores on a phone's disk and the Keystore's record, across app starts. */
function phone(plain: Record<string, string> = {}) {
  const disk = new Map<Which, Map<string, string>>([["plain", new Map(Object.entries(plain))]]);
  const p = {
    disk, moved: false, loses: false, stopAfterCopy: false,
    start(sealed: boolean): Values {
      return openSettings({
        sealed,
        isMoved: () => p.moved,
        setMoved: (on) => { if (p.stopAfterCopy) throw new Error("killed"); p.moved = on; },
        exists: (w) => disk.has(w),
        remove: (w) => void disk.delete(w),
        storeOf: (w) => {
          if (!disk.has(w)) disk.set(w, new Map());
          const m = disk.get(w)!;
          return { getAllKeys: () => [...m.keys()], getString: (k) => m.get(k), set: (k, v) => { if (!p.loses) m.set(k, v); } };
        },
      });
    },
  };
  return p;
}
const MACHINES = { machines: '[{"id":"hilltop"}]', settings: "{}" };

describe("settings in the plain and the encrypted store", () => {
  it("stay where they are in a build without This phone", () => {
    const p = phone(MACHINES);
    expect(p.start(false).getString("machines")).toBe(MACHINES.machines);
    expect([...p.disk.keys()]).toEqual(["plain"]);
  });
  it("move into the encrypted store, and back when a build without This phone is installed again", () => {
    const p = phone(MACHINES);
    p.start(true).set("drafts", "x");
    expect([...p.disk.keys()]).toEqual(["encrypted"]);
    expect(p.start(true).getString("machines")).toBe(MACHINES.machines);
    const back = p.start(false);
    expect([back.getString("machines"), back.getString("drafts")]).toEqual([MACHINES.machines, "x"]);
    expect([...p.disk.keys()]).toEqual(["plain"]);
    expect(p.start(true).getString("drafts")).toBe("x");
  });
  it("plain ones an agent leaves after the move are thrown away, even with the encrypted ones deleted", () => {
    const p = phone(MACHINES);
    p.start(true);
    p.disk.delete("encrypted");
    p.disk.set("plain", new Map([["queue", "forged"]]));
    expect(p.start(true).getString("queue")).toBeUndefined();
    expect(p.disk.has("plain")).toBe(false);
  });
  it("are still whole after a move that was cut short, and move the next time", () => {
    const p = phone(MACHINES);
    p.stopAfterCopy = true;
    expect(() => p.start(true)).toThrow("killed");
    expect(p.disk.get("plain")!.size).toBe(2);
    p.stopAfterCopy = false;
    p.disk.get("encrypted")!.set("stale", "x");
    const now = p.start(true);
    expect([now.getString("machines"), now.getString("stale")]).toEqual([MACHINES.machines, undefined]);
  });
  it("are used where they are when the copy doesn't read back whole", () => {
    const p = phone(MACHINES);
    p.loses = true;
    expect(p.start(true).getString("machines")).toBe(MACHINES.machines);
    expect([p.moved, p.disk.has("plain")]).toEqual([false, true]);
  });
});
