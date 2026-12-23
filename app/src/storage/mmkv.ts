import { HarnsPhone } from "harns-phone";
import { HarnsSsh } from "harns-ssh";
import { createMMKV, existsMMKV } from "react-native-mmkv";
import type { Backing } from "./backing";
import { openSettings } from "./sealed";

let instance: Backing | null = null;

const ID = { plain: "harns", encrypted: "harns-sealed" } as const;

/** The app's MMKV store (one instance), as a Backing: encrypted in builds that run agents on the phone. */
export function mmkvBacking(): Backing {
  if (instance) return instance;
  const mmkv = openSettings({
    sealed: HarnsPhone.hasToolset(),
    isMoved: () => HarnsSsh.isDataMoved(),
    setMoved: (moved) => HarnsSsh.setDataMoved(moved),
    storeOf: (which) => createMMKV(which === "plain" ? { id: ID.plain } : { id: ID.encrypted, encryptionKey: HarnsSsh.dataKey(), encryptionType: "AES-256" }),
    exists: (which) => existsMMKV(ID[which]),
    remove: (which) => HarnsSsh.deleteStore(ID[which]),
  });
  instance = {
    getString: (k) => mmkv.getString(k),
    set: (k, v) => mmkv.set(k, v),
    remove: (k) => void mmkv.remove(k),
  };
  return instance;
}
