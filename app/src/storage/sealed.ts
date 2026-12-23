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
  /** Recorded in the Keystore, out of the phone's agents' reach; so is `isFresh`: the person chose to start over. */
  isMoved(): boolean;
  setMoved(moved: boolean): void;
  isFresh(): boolean;
  /** Whether the encrypted store's key is there and opens. */
  hasKey(): boolean;
  renewKey(): void;
  storeOf(which: "plain" | "encrypted"): V;
  exists(which: "plain" | "encrypted"): boolean;
  /** Deletes its files; one already opened must stay usable. */
  remove(which: "plain" | "encrypted"): void;
  /** Copies the encrypted store before it's opened, and lets the copy go once it turned out whole. */
  keepCopy(): void;
  foundWhole(): void;
}

/** In every encrypted store, so that one without any keys is known to be damaged. */
const CHECK = "sealed.check";

/** Copies every value, then reads each one back: false when any didn't arrive. */
function copyAll(from: Values, to: Values): boolean {
  const keys = from.getAllKeys().filter((k) => k !== CHECK);
  for (const k of keys) { const v = from.getString(k); if (v !== undefined) to.set(k, v); }
  return keys.every((k) => to.getString(k) === from.getString(k));
}

/** The encrypted store, or null when it's damaged: its key or files are gone, or MMKV found nothing it could read. */
function openEncrypted<V extends Values>(s: Stores<V>): V | null {
  const fresh = s.isFresh();
  if (!s.hasKey() || (!fresh && !s.exists("encrypted"))) return null;
  s.keepCopy();
  const store = s.storeOf("encrypted");
  if (!fresh && !store.getAllKeys().length) return null;
  store.set(CHECK, "1");
  s.foundWhole();
  return store;
}

/**
 * The store this build keeps its settings in, with the settings moved there from the other one: into the encrypted
 * store the first time a build with This phone runs, and back when a build without it does. The old store goes only once
 * the copy was read back whole and the move is recorded, so one cut short starts over from the store that still has
 * everything. After the move, a plain store is never read again: only an agent on the phone could have put it there.
 *
 * Null when the encrypted settings are damaged: nothing is changed then, and the person decides (DamagedScreen).
 */
export function openSettings<V extends Values>(s: Stores<V>): V | null {
  const moved = s.isMoved();
  if (s.sealed === moved) {
    const store = s.sealed ? openEncrypted(s) : s.storeOf("plain");
    const other = s.sealed ? "plain" : "encrypted";
    if (store && s.exists(other)) s.remove(other);
    return store;
  }
  const [from, to] = s.sealed ? (["plain", "encrypted"] as const) : (["encrypted", "plain"] as const);
  const source = s.sealed ? s.storeOf("plain") : openEncrypted(s);
  if (!source) return null;
  if (s.exists(to)) s.remove(to); // left by a move that was cut short
  if (s.sealed) s.renewKey();
  const target = s.storeOf(to);
  if (!copyAll(source, target)) return source;
  if (s.sealed) target.set(CHECK, "1");
  s.setMoved(s.sealed);
  s.remove(from);
  return target;
}
