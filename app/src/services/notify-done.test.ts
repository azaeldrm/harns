import { AppState } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { useSettings, useTerminals } from "@/stores";
import { notifier } from "./needs-you";

const setApp = (s: "active" | "background") => Object.defineProperty(AppState, "currentState", { value: s, configurable: true });
const state = (address: string, s: string) => useTerminals.getState().set("m1", { seq: Date.now(), terminals: { [address]: { address, labels: { "harns.title": "Docs pass" }, cwd: "/srv/code/x", status: { state: s } } } } as never);
const doneCalls = () => (HarnsSsh.notify as jest.Mock).mock.calls.filter((c) => c[1] === "agent-done");

beforeAll(() => { jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: jest.fn() })) as never); notifier.start(); });
beforeEach(() => jest.clearAllMocks());

describe("done notifications (settings.notifyDone)", () => {
  it("on by default: each agent finishing in the background gets its own notification", () => {
    expect(useSettings.getState().notifyDone).toBe(true);
    setApp("background");
    state("t1", "working"); state("t1", "done");
    state("t4", "working"); state("t4", "idle");
    expect(doneCalls().map((c) => c[0])).toEqual(["done:m1/t1", "done:m1/t4"]);
  });
  it("turned off, finishing posts nothing", () => {
    useSettings.getState().update({ notifyDone: false });
    setApp("background");
    state("t5", "working"); state("t5", "done");
    expect(doneCalls()).toHaveLength(0);
    useSettings.getState().update({ notifyDone: true });
  });
  it("on: finishing in the background posts 'finished'; in the foreground it doesn't", () => {
    useSettings.getState().update({ notifyDone: true });
    setApp("background");
    state("t2", "working"); state("t2", "done");
    expect(doneCalls()).toHaveLength(1);
    expect(doneCalls()[0][2]).toBe("Docs pass finished");
    setApp("active");
    state("t3", "working"); state("t3", "idle");
    expect(doneCalls()).toHaveLength(1);
  });
  it("needs-you is posted in the background and cleared once the agent moves on", async () => {
    setApp("background");
    state("t4", "working"); state("t4", "blocked");
    await new Promise((r) => setTimeout(r, 20));
    expect((HarnsSsh.notify as jest.Mock).mock.calls.find((c) => c[1] === "needs-you")?.[2]).toBe("Docs pass needs you");
    state("t4", "working");
    expect(HarnsSsh.clearNotification).toHaveBeenCalledWith("needs:m1/t4");
    setApp("active");
  });
});
