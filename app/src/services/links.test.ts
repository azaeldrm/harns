import { AppState } from "react-native";
import { useMachines, useTerminals } from "@/stores";
import { COALESCE_MS, links, setCoalesceTerminals } from "./links";

const mockReport = new Map<string, (state: object) => void>();
jest.mock("./machine-service", () => ({
  MachineService: class {
    constructor(open: unknown, events: { onTerminals(state: object): void }) { mockReport.set("last", (s) => events.onTerminals(s)); }
    start() {}
    stop() {}
    foreground() {}
    background() {}
  },
}));

let appState: (s: string) => void;
let report: (seq: number) => void;
const seen: number[] = [];
const machine = { id: "m1", name: "box", user: "a", hostKey: { alg: "ssh-ed25519", key: "K", sha256: "s" } };

beforeAll(() => {
  const listen = jest.spyOn(AppState, "addEventListener");
  links.start();
  const change = listen.mock.calls[0][1] as (s: string) => void;
  appState = (s) => { AppState.currentState = s as never; change(s); };
  useTerminals.subscribe((s) => { const seq = s.byMachine.m1?.seq; if (seq != null && seq !== seen.at(-1)) seen.push(seq); });
});

beforeEach(() => {
  jest.useFakeTimers();
  appState("active");
  useMachines.getState().add(machine as never);
  const events = mockReport.get("last")!;
  report = (seq) => events({ seq, terminals: {} });
  seen.length = 0;
});

afterEach(() => {
  setCoalesceTerminals(false);
  useMachines.getState().forget("m1");
  jest.useRealTimers();
});

describe("coalescing the terminals store", () => {
  it("off, every report reaches the store at once", () => {
    report(1); report(2);
    expect(seen).toEqual([1, 2]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("on, the store changes at most once a second and ends on the latest", () => {
    setCoalesceTerminals(true);
    report(1);
    expect(seen).toEqual([1]);
    report(2); report(3);
    jest.advanceTimersByTime(COALESCE_MS - 1);
    expect(seen).toEqual([1]);
    jest.advanceTimersByTime(1);
    expect(seen).toEqual([1, 3]);
    report(4);
    expect(seen).toEqual([1, 3]);
    jest.advanceTimersByTime(COALESCE_MS);
    expect(seen).toEqual([1, 3, 4]);
    jest.advanceTimersByTime(COALESCE_MS);
    expect(jest.getTimerCount()).toBe(0);
    report(5);
    expect(seen).toEqual([1, 3, 4, 5]);
  });

  it("switching off delivers what is held", () => {
    setCoalesceTerminals(true);
    report(1); report(2);
    setCoalesceTerminals(false);
    expect(seen).toEqual([1, 2]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("going to the background delivers what is held, and nothing is held there", () => {
    setCoalesceTerminals(true);
    report(1); report(2);
    appState("background");
    expect(seen).toEqual([1, 2]);
    report(3); report(4);
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("a removed machine's held state never comes back", () => {
    setCoalesceTerminals(true);
    report(1); report(2);
    useMachines.getState().forget("m1");
    jest.advanceTimersByTime(COALESCE_MS);
    expect(useTerminals.getState().byMachine.m1).toBeUndefined();
  });
});
