/** A key-value store as the move between the plain and the encrypted one needs it. */
export interface Values {
  getAllKeys(): string[];
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
}

/** The two stores harns's settings can be in, and where they are now. */
export interface Stores<V extends Values> {
  /** Whether this build runs agents on the phone, which can read harns's files: its settings are encrypted. */
  sealed: boolean;
  /** Recorded in the Keystore, out of the phone's agents' reach. */
  isMoved(): boolean;
  setMoved(moved: boolean): void;
  storeOf(which: "plain" | "encrypted"): V;
  exists(which: "plain" | "encrypted"): boolean;
  /** Deletes its files; one already opened must stay usable. */
  remove(which: "plain" | "encrypted"): void;
}

/** Copies every value, then reads each one back: false when any didn't arrive. */
function copyAll(from: Values, to: Values): boolean {
  const keys = from.getAllKeys();
  for (const k of keys) { const v = from.getString(k); if (v !== undefined) to.set(k, v); }
  return keys.every((k) => to.getString(k) === from.getString(k));
}

/**
 * The store this build keeps its settings in, with the settings moved there from the other one: into the encrypted
 * store the first time a build with This phone runs, and back when a build without it does. The old store goes only once
 * the copy was read back whole and the move is recorded, so one cut short starts over from the store that still has
 * everything. After the move, a plain store is never read again: only an agent on the phone could have put it there.
 */
export function openSettings<V extends Values>(s: Stores<V>): V {
  const moved = s.isMoved();
  if (s.sealed === moved) {
    const other = s.sealed ? "plain" : "encrypted";
    if (s.exists(other)) s.remove(other);
    return s.storeOf(s.sealed ? "encrypted" : "plain");
  }
  const [from, to] = s.sealed ? (["plain", "encrypted"] as const) : (["encrypted", "plain"] as const);
  if (s.exists(to)) s.remove(to); // left by a move that was cut short
  const target = s.storeOf(to), source = s.storeOf(from);
  if (!copyAll(source, target)) return source;
  s.setMoved(s.sealed);
  s.remove(from);
  return target;
}
