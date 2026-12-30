import * as Notifications from "expo-notifications";
import { AppState } from "react-native";
import { busyCount } from "@harns/core/model/watcher.js";
import { HarnsSsh } from "harns-ssh";
import type { Backing } from "@/storage/backing";
import { mmkvBacking } from "@/storage/mmkv";
import { useTerminals } from "@/stores";
import { background } from "@/services/background";

const ASKED = "asked.watch-permissions";

/**
 * Android's dialogs need the app open, but the watcher starts as it leaves; so the first time an agent is busy while
 * harns is open, it asks once for notifications and to be left out of battery optimisation (One UI otherwise kills the
 * watcher). Remembered either way: the settings screen offers both again.
 */
export function askWatchPermissionsOnce(store: Backing = mmkvBacking()) {
  if (store.getString(ASKED)) return;
  const check = async () => {
    if (store.getString(ASKED) || AppState.currentState !== "active" || busyCount(useTerminals.getState().byMachine) === 0) return;
    store.set(ASKED, "1");
    unsubscribe();
    await askWatchPermissions();
  };
  const unsubscribe = useTerminals.subscribe(() => background(check()));
  background(check());
}

/** Asks for notifications, then the battery exemption (each only if not already granted). */
export async function askWatchPermissions() {
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (perm && !perm.granted && perm.canAskAgain) await Notifications.requestPermissionsAsync().catch(() => null);
  if (!HarnsSsh.isIgnoringBatteryOptimizations()) HarnsSsh.requestIgnoreBatteryOptimizations();
}

/** Status of both permissions separately so Settings can tell notifications apart from battery optimisation. */
export async function watchPermissionsStatus(): Promise<{ notifications: boolean; battery: boolean }> {
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  return {
    notifications: Boolean(perm?.granted),
    battery: HarnsSsh.isIgnoringBatteryOptimizations(),
  };
}

/** Whether both are granted (Settings offers the prompts only while one is missing). */
export async function watchPermissionsGranted(): Promise<boolean> {
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  return Boolean(perm?.granted) && HarnsSsh.isIgnoringBatteryOptimizations();
}
