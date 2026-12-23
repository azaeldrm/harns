import { HarnsPhone } from "harns-phone";
import { HarnsSsh } from "harns-ssh";
import { createMMKV, existsMMKV } from "react-native-mmkv";
import { memoryBacking, type Backing } from "./backing";
import { ENCRYPTED_DB } from "./db";
import { openSettings } from "./sealed";

let instance: Backing | null = null;
let damaged = false;

const ID = { plain: "harns", encrypted: "harns-sealed" } as const;
/** The encrypted store as it was before MMKV opened it. */
const COPY = "harns-sealed-before";

/**
 * The app's MMKV store (one instance), as a Backing: encrypted in builds that run agents on the phone. When those
 * settings are damaged, an empty one that nothing outlives.
 */
export function mmkvBacking(): Backing {
  if (instance) return instance;
  const mmkv = openSettings({
    sealed: HarnsPhone.hasToolset(),
    isMoved: () => HarnsSsh.isDataMoved(),
    setMoved: (moved) => HarnsSsh.setDataMoved(moved),
    isFresh: () => HarnsSsh.isDataFresh(),
    hasKey: () => HarnsSsh.dataKey() !== null,
    renewKey: () => HarnsSsh.renewDataKey(),
    storeOf: (which) => createMMKV(which === "plain" ? { id: ID.plain } : { id: ID.encrypted, encryptionKey: HarnsSsh.dataKey()!, encryptionType: "AES-256" }),
    exists: (which) => existsMMKV(ID[which]),
    remove: (which) => HarnsSsh.deleteStore(ID[which]),
    keepCopy: () => HarnsSsh.copyStore(ID.encrypted, COPY),
    foundWhole: () => { HarnsSsh.deleteStore(COPY); HarnsSsh.setDataFresh(false); },
  });
  damaged = !mmkv;
  instance = mmkv ? {
    getString: (k) => mmkv.getString(k),
    set: (k, v) => mmkv.set(k, v),
    remove: (k) => void mmkv.remove(k),
  } : memoryBacking();
  return instance;
}

/** Whether the settings couldn't be read: nothing may start then, and the app shows only DamagedScreen. */
export function settingsDamaged(): boolean {
  mmkvBacking();
  return damaged;
}

/** Sets the damaged settings aside and ends harns; it opens with empty ones. A plain store goes too: an agent may have put it there. */
export function startOver(): void {
  const mmkv = [COPY, ID.encrypted, ID.plain].flatMap((id) => [`mmkv/${id}`, `mmkv/${id}.crc`]);
  HarnsSsh.setAside([...mmkv, ...["", "-wal", "-shm"].map((end) => `SQLite/${ENCRYPTED_DB}${end}`)]);
  const sealed = HarnsPhone.hasToolset();
  if (sealed) HarnsSsh.renewDataKey();
  HarnsSsh.setDataFresh(sealed);
  HarnsSsh.setDataMoved(sealed);
  HarnsSsh.quit();
}
