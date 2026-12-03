import { AppState } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { useSettings, useTerminals } from "@/stores";
import { notifier } from "./needs-you";
import { viewing } from "./viewing";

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
  it("on: finishing in the background posts 'finished'; in front, only while its own conversation isn't open", () => {
    useSettings.getState().update({ notifyDone: true });
    setApp("background");
    state("t2", "working"); state("t2", "done");
    expect(doneCalls()).toHaveLength(1);
    expect(doneCalls()[0][2]).toBe("Docs pass finished");
    setApp("active");
    viewing.set("m1/t3");
    state("t3", "working"); state("t3", "idle");
    expect(doneCalls()).toHaveLength(1);
    viewing.set(null);
  });
  it("the app open on another screen (home, another conversation): finishing posts, and opening it clears it", () => {
    setApp("active");
    viewing.set(null);
    state("t6", "working"); state("t6", "done");
    viewing.set("m1/t9");
    state("t7", "working"); state("t7", "idle");
    expect(doneCalls().map((c) => c[0])).toEqual(["done:m1/t6", "done:m1/t7"]);
    viewing.set("m1/t6");
    expect(HarnsSsh.clearNotification).toHaveBeenCalledWith("done:m1/t6");
    expect(HarnsSsh.clearNotification).not.toHaveBeenCalledWith("done:m1/t7");
    viewing.set(null);
  });
  it("needs-you is posted in front while another conversation is open, not while its own is", async () => {
    setApp("active");
    viewing.set("m1/t9");
    state("t8", "working"); state("t8", "blocked");
    viewing.set("m1/t10");
    state("t10", "working"); state("t10", "blocked");
    await new Promise((r) => setTimeout(r, 20));
    expect((HarnsSsh.notify as jest.Mock).mock.calls.filter((c) => c[1] === "needs-you").map((c) => c[0])).toEqual(["needs:m1/t8"]);
    viewing.set(null);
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
  it("sub-sessions don't notify when they finish (they report to the agent that started them), but do when they need you", async () => {
    setApp("background");
    const sub = (s: string) => useTerminals.getState().set("m1", { seq: Date.now(), terminals: { s1: { address: "s1", parent: "t1", labels: { "harns.title": "Helper" }, cwd: "/w", status: { state: s } } } } as never);
    sub("working"); sub("done");
    sub("working"); sub("blocked");
    await new Promise((r) => setTimeout(r, 20));
    expect((HarnsSsh.notify as jest.Mock).mock.calls.filter((c) => String(c[0]).endsWith("m1/s1")).map((c) => c[0])).toEqual(["needs:m1/s1"]);
    setApp("active");
  });
});
