import { openSettings, type Values } from "./sealed";

type Which = "plain" | "encrypted";

/** Two stores on a phone's disk and what the Keystore records, across app starts. */
function phone(plain: Record<string, string> = {}) {
  const disk = new Map<Which, Map<string, string>>([["plain", new Map(Object.entries(plain))]]);
  const p = {
    disk, moved: false, fresh: false, key: false, copy: null as Map<string, string> | null, loses: false, stopAfterCopy: false,
    start(sealed: boolean): Values | null {
      return openSettings({
        sealed,
        isMoved: () => p.moved,
        setMoved: (on) => { if (p.stopAfterCopy) throw new Error("killed"); p.moved = on; },
        isFresh: () => p.fresh,
        hasKey: () => p.key,
        renewKey: () => { p.key = true; },
        exists: (w) => disk.has(w),
        remove: (w) => void disk.delete(w),
        keepCopy: () => { p.copy ??= new Map(disk.get("encrypted")); },
        foundWhole: () => { p.copy = null; p.fresh = false; },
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
    expect(p.start(false)!.getString("machines")).toBe(MACHINES.machines);
    expect([...p.disk.keys()]).toEqual(["plain"]);
  });
  it("move into the encrypted store, and back when a build without This phone is installed again", () => {
    const p = phone(MACHINES);
    p.start(true)!.set("drafts", "x");
    expect([...p.disk.keys()]).toEqual(["encrypted"]);
    expect(p.start(true)!.getString("machines")).toBe(MACHINES.machines);
    const back = p.start(false)!;
    expect([back.getString("machines"), back.getString("drafts")]).toEqual([MACHINES.machines, "x"]);
    expect([...p.disk.keys()]).toEqual(["plain"]);
    expect(p.start(true)!.getString("drafts")).toBe("x");
  });
  it("plain ones an agent leaves after the move are thrown away", () => {
    const p = phone(MACHINES);
    p.start(true);
    p.disk.set("plain", new Map([["queue", "forged"]]));
    expect(p.start(true)!.getString("queue")).toBeUndefined();
    expect(p.disk.has("plain")).toBe(false);
  });
  it("are still whole after a move that was cut short, and move the next time", () => {
    const p = phone(MACHINES);
    p.stopAfterCopy = true;
    expect(() => p.start(true)).toThrow("killed");
    expect(p.disk.get("plain")!.size).toBe(2);
    p.stopAfterCopy = false;
    p.disk.get("encrypted")!.set("stale", "x");
    const now = p.start(true)!;
    expect([now.getString("machines"), now.getString("stale")]).toEqual([MACHINES.machines, undefined]);
  });
  it("are used where they are when the copy doesn't read back whole", () => {
    const p = phone(MACHINES);
    p.loses = true;
    expect(p.start(true)!.getString("machines")).toBe(MACHINES.machines);
    expect([p.moved, p.disk.has("plain")]).toEqual([false, true]);
  });
});

describe("damaged encrypted settings", () => {
  const moved = () => { const p = phone(MACHINES); p.start(true); return p; };
  it.each([true, false])("are never replaced by empty ones: deleted files (This phone: %s)", (sealed) => {
    const p = moved();
    p.disk.delete("encrypted");
    p.disk.set("plain", new Map([["queue", "forged"]]));
    expect(p.start(sealed)).toBeNull();
    expect([p.moved, p.disk.get("plain")!.get("queue")]).toEqual([true, "forged"]); // nothing was touched
  });
  it.each([true, false])("are never replaced by empty ones: a key that's gone (This phone: %s)", (sealed) => {
    const p = moved();
    p.key = false;
    expect(p.start(sealed)).toBeNull();
    expect(p.disk.get("encrypted")!.get("machines")).toBe(MACHINES.machines);
  });
  it("that MMKV emptied as it opened them are still in the copy, at the next start too", () => {
    const p = moved(), before = new Map(p.disk.get("encrypted"));
    const all = p.disk.get("encrypted")!;
    p.copy = before; // what keepCopy took before MMKV threw the values away
    all.clear();
    expect(p.start(true)).toBeNull();
    expect(p.start(true)).toBeNull();
    expect(p.copy!.get("machines")).toBe(MACHINES.machines);
  });
  it("are empty after starting over, once", () => {
    const p = moved();
    p.disk.clear();
    p.fresh = true;
    expect(p.start(true)!.getString("machines")).toBeUndefined();
    expect(p.start(true)).not.toBeNull();
    p.disk.clear();
    expect(p.start(true)).toBeNull();
  });
  it("aren't reported by a new install with nothing saved yet", () => {
    const p = phone();
    expect(p.start(true)).not.toBeNull();
    expect(p.start(true)).not.toBeNull();
  });
});
