import * as Notifications from "expo-notifications";
import { AppState } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { memoryBacking } from "@/storage/backing";
import { useTerminals } from "@/stores";
import { askWatchPermissionsOnce } from "./watch-permissions";

jest.mock("expo-notifications", () => ({ getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })), requestPermissionsAsync: jest.fn(async () => ({ granted: true })) }));
const flush = () => new Promise((r) => setImmediate(r));

describe("asking for the watcher's permissions", () => {
  it("asks once, the first time an agent is busy while the app is open", async () => {
    Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
    (HarnsSsh.isIgnoringBatteryOptimizations as jest.Mock).mockReturnValue(false);
    const store = memoryBacking();
    askWatchPermissionsOnce(store);
    await flush();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled(); // nothing busy yet
    useTerminals.getState().set("m9", { seq: 1, terminals: { t1: { address: "t1", status: { state: "working" } } } } as never);
    await flush();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(HarnsSsh.requestIgnoreBatteryOptimizations).toHaveBeenCalledTimes(1);
    askWatchPermissionsOnce(store);
    useTerminals.getState().set("m9", { seq: 2, terminals: { t1: { address: "t1", status: { state: "blocked" } } } } as never);
    await flush();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });
});
