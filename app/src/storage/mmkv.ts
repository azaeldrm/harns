import { createMMKV } from "react-native-mmkv";
import type { Backing } from "./backing";

let instance: Backing | null = null;

/** The app's MMKV store (one instance, id "harns"), as a Backing. */
export function mmkvBacking(): Backing {
  if (instance) return instance;
  const mmkv = createMMKV({ id: "harns" });
  instance = {
    getString: (k) => mmkv.getString(k),
    set: (k, v) => mmkv.set(k, v),
    remove: (k) => void mmkv.remove(k),
  };
  return instance;
}
