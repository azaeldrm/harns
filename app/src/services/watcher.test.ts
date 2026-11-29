import { AppState } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { useTerminals } from "@/stores";
import { watcher } from "./watcher";

let appListener: (s: string) => void = () => {};
let stoppedListener: (e: { reason: string }) => void = () => {};
const setApp = (s: "active" | "background") => { Object.defineProperty(AppState, "currentState", { value: s, configurable: true }); appListener(s); };
const busy = (state: string) => useTerminals.getState().set("m1", { seq: 1, terminals: { t1: { address: "t1", status: { state } } } } as never);
const flush = () => new Promise((r) => setImmediate(r));

beforeAll(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, fn: (s: string) => void) => { appListener = fn; return { remove: jest.fn() }; }) as never);
  (HarnsSsh.addListener as jest.Mock).mockImplementation((event: string, fn: any) => { if (event === "onWatcherStopped") stoppedListener = fn; return { remove: jest.fn() }; });
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  watcher.start();
});
beforeEach(() => jest.clearAllMocks());

describe("watcher controller", () => {
  it("going to the background with an agent working starts the native watcher; opening the app stops it", async () => {
    busy("working");
    setApp("background");
    await flush();
    expect(HarnsSsh.startWatcher).toHaveBeenCalledWith(1, 4);
    setApp("active");
    await flush();
    expect(HarnsSsh.stopWatcher).toHaveBeenCalled();
  });

  it("the notification's Stop (a native event) stops it and it stays stopped while in the background", async () => {
    busy("working");
    setApp("background");
    await flush();
    stoppedListener({ reason: "stopped" });
    await flush();
    expect(HarnsSsh.stopWatcher).toHaveBeenCalledTimes(1);
    busy("blocked");
    await flush();
    expect(HarnsSsh.startWatcher).toHaveBeenCalledTimes(1);
    setApp("active");
    await flush();
  });

  it("nothing busy: going to the background starts nothing", async () => {
    busy("idle");
    setApp("background");
    await flush();
    expect(HarnsSsh.startWatcher).not.toHaveBeenCalled();
    setApp("active");
  });

  it("when Android refuses to start it, the links are let go as usual", async () => {
    (HarnsSsh.startWatcher as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("no"), { code: "watcher_not_allowed" }));
    const seen: [boolean, string | undefined][] = [];
    watcher.onChange = (r, why) => seen.push([r, why]);
    busy("working");
    setApp("background");
    await flush();
    expect(seen).toEqual([[false, "not_allowed"]]);
    watcher.onChange = undefined;
    setApp("active");
  });
});
