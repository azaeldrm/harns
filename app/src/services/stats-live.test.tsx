import { AppState, type AppStateStatus } from "react-native";
import { act, renderHook } from "@testing-library/react-native";
import { CONTAINERS_EVERY } from "@harns/core/model/stats-parts.js";
import { readContainers } from "@harns/core/model/stats.js";
import { useMachines, useTerminals } from "@/stores";
import { links } from "./links";
import { PROBE_ARGV } from "./machine-stats";
import { hcExec, MACHINES_EVERY, useAgentCounts, useContainerReads, useMachineRows } from "./stats-live";

const b64 = (s: string) => Buffer.from(s).toString("base64");

function mkMachine(id: string, name: string) {
  return { id, name, user: "a", hostKey: { alg: "ssh-ed25519", key: "K", sha256: "s" }, hcPath: "~/.local/bin/hc", addedMs: 1 };
}

function resetStores() {
  for (const m of [...useMachines.getState().machines]) useMachines.getState().forget(m.id);
  for (const id of Object.keys(useTerminals.getState().byMachine)) useTerminals.getState().drop(id);
}

/** Captures AppState change listeners so tests can switch between active and background deterministically. */
function mockAppState(initial: AppStateStatus = "active") {
  const listeners = new Set<(s: AppStateStatus) => void>();
  Object.defineProperty(AppState, "currentState", { configurable: true, writable: true, value: initial });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, fn) => {
    listeners.add(fn);
    return { remove: () => { listeners.delete(fn); } };
  });
  return {
    set(next: AppStateStatus) {
      (AppState as { currentState: AppStateStatus }).currentState = next;
      for (const fn of [...listeners]) fn(next);
    },
    count: () => listeners.size,
  };
}

describe("useAgentCounts", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    resetStores();
  });

  it("counts live working and blocked agents and sub-agents like the tree, ignoring shells and finished terminals", async () => {
    useTerminals.getState().set("m1", {
      seq: 1,
      terminals: {
        a1: { address: "a1", state: "live", created_ms: 100, status: { app: "claude-code", state: "working" } },
        s1: { address: "s1", parent: "a1", state: "live", created_ms: 200, status: { state: "blocked" } },
        a2: { address: "a2", state: "live", created_ms: 300, status: { app: "codex", state: "error" } },
        sh: { address: "sh", state: "live", created_ms: 400, foreground: { name: "bash" } },
        fin: { address: "fin", state: "finished", created_ms: 500, status: { app: "claude-code", state: "working" } },
      },
    });
    const h = await renderHook(() => useAgentCounts());
    expect(h.result.current).toEqual({ working: 1, blocked: 2 });
  });

  it("returns a stable object and does not re-render when unrelated terminal fields change", async () => {
    useTerminals.getState().set("m1", {
      seq: 1,
      terminals: {
        a1: { address: "a1", state: "live", title: "First", created_ms: 100, status: { app: "claude-code", state: "working" } },
      },
    });
    let renders = 0;
    const h = await renderHook(() => {
      renders++;
      return useAgentCounts();
    });
    const firstRef = h.result.current;
    expect(firstRef).toEqual({ working: 1, blocked: 0 });
    const rendersBefore = renders;

    // Title change and adding an idle plain shell do not alter working/blocked counts.
    await act(async () => {
      useTerminals.getState().set("m1", {
        seq: 2,
        terminals: {
          a1: { address: "a1", state: "live", title: "Renamed", created_ms: 100, status: { app: "claude-code", state: "working" } },
          sh: { address: "sh", state: "live", created_ms: 200, foreground: { name: "bash" } },
        },
      });
    });
    expect(h.result.current).toBe(firstRef);
    expect(renders).toBe(rendersBefore);

    // Changing a counted state re-renders with updated counts.
    await act(async () => {
      useTerminals.getState().set("m1", {
        seq: 3,
        terminals: {
          a1: { address: "a1", state: "live", title: "Renamed", created_ms: 100, status: { app: "claude-code", state: "blocked" } },
        },
      });
    });
    expect(h.result.current).toEqual({ working: 0, blocked: 1 });
    expect(renders).toBe(rendersBefore + 1);
  });
});

describe("useMachineRows", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: 1_700_000_000_000 });
    jest.restoreAllMocks();
    resetStores();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("keys by id with display name in name, probes every 5 s while active and foreground, keeps last sample on failure, and drops after 15 s", async () => {
    const appState = mockAppState("active");
    useMachines.getState().add(mkMachine("id-1", "devbox"));
    useMachines.getState().add(mkMachine("id-2", "devbox"));
    useMachines.getState().setState("id-1", "connected");
    useMachines.getState().setState("id-2", "offline");
    useTerminals.getState().set("id-1", {
      seq: 1,
      terminals: {
        t1: { address: "t1", state: "live", created_ms: 1, status: { app: "claude-code", state: "working" } },
      },
    });

    let fail = false;
    const call = jest.fn(async () => {
      if (fail) throw new Error("probe hiccup");
      return { code: 0, stdout: b64('{"cpu": 25, "memory": 60, "gpus": {"nvidia": ["gpu0, 77"]}}'), stderr: "" };
    });
    jest.spyOn(links, "service").mockImplementation((id) => (id === "id-1" ? { conn: { call } } as never : undefined));

    const h = await renderHook(({ active }: { active: boolean }) => useMachineRows(active), { initialProps: { active: false } });
    expect(call).not.toHaveBeenCalled();
    expect(h.result.current.map((r) => [r.key, r.name, r.online, r.agents, r.working])).toEqual([
      ["id-1", "devbox", true, 1, 1],
      ["id-2", "devbox", false, 0, 0],
    ]);

    // Activate: probes immediately using only PROBE_ARGV (no disks script).
    await h.rerender({ active: true });
    await act(async () => { await Promise.resolve(); });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("machine.exec", { argv: PROBE_ARGV, timeout: 15 });
    expect(h.result.current[0]).toMatchObject({ key: "id-1", name: "devbox", cpu: 25, memory: 60, gpu: ["gpu0, 77"] });

    // One failed tick at +5 s keeps the last sample.
    fail = true;
    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY); await Promise.resolve(); });
    expect(call).toHaveBeenCalledTimes(2);
    expect(h.result.current[0]).toMatchObject({ cpu: 25, memory: 60, gpu: ["gpu0, 77"] });

    // Past 15 s (+20 s total) with continued failure, the 5 s tick re-evaluates and core drops the stale sample.
    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY * 3); await Promise.resolve(); });
    expect(h.result.current[0]).toMatchObject({ cpu: null, memory: null, gpu: [] });

    // Backgrounding stops polling; returning to foreground resumes.
    const countBeforeBg = call.mock.calls.length;
    await act(async () => { appState.set("background"); });
    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY * 3); await Promise.resolve(); });
    expect(call).toHaveBeenCalledTimes(countBeforeBg);

    fail = false;
    await act(async () => { appState.set("active"); await Promise.resolve(); });
    expect(call.mock.calls.length).toBeGreaterThan(countBeforeBg);
    expect(h.result.current[0]).toMatchObject({ cpu: 25, memory: 60 });

    // Leaving the Stats tab stops polling.
    const countBeforeInactive = call.mock.calls.length;
    await h.rerender({ active: false });
    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY * 3); await Promise.resolve(); });
    expect(call).toHaveBeenCalledTimes(countBeforeInactive);
  });

  it("does not overlap reads for one machine when a probe takes longer than 5 s", async () => {
    mockAppState("active");
    useMachines.getState().add(mkMachine("m1", "box"));
    useMachines.getState().setState("m1", "connected");
    let resolveProbe!: (v: unknown) => void;
    const call = jest.fn(() => new Promise((r) => { resolveProbe = r; }));
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as never);

    await renderHook(() => useMachineRows(true));
    expect(call).toHaveBeenCalledTimes(1);

    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY * 2); });
    expect(call).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveProbe({ code: 0, stdout: b64('{"cpu": 10, "memory": 40, "gpus": {}}'), stderr: "" });
      await Promise.resolve();
    });
    await act(async () => { jest.advanceTimersByTime(MACHINES_EVERY); });
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe("useContainerReads and hcExec", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: 1_700_000_000_000 });
    jest.restoreAllMocks();
    resetStores();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("hcExec reports missing docker as missing, daemon errors as error, and parses running containers", async () => {
    const missingConn = { call: jest.fn(async () => ({ code: 127, stdout: "", stderr: b64("sh: 1: exec: docker: not found\n") })) };
    await expect(readContainers(hcExec(missingConn as never), "m1")).resolves.toEqual({ missing: true });
    // Verifies the command uses the login shell and adds common docker PATH directories.
    const argv = (missingConn.call.mock.calls[0] as any)[1].argv as string[];
    expect(argv[0]).toBe("sh");
    expect(argv[1]).toBe("-c");
    expect(argv[2]).toContain("/usr/local/bin");
    expect(argv[2]).toContain("-lc");

    const errorConn = { call: jest.fn(async () => ({ code: 1, stdout: "", stderr: b64("Cannot connect to the Docker daemon\n") })) };
    await expect(readContainers(hcExec(errorConn as never), "m1")).resolves.toEqual({ error: "Cannot connect to the Docker daemon" });

    const rpcErrConn = { call: jest.fn(async () => { throw new Error("request timed out"); }) };
    await expect(readContainers(hcExec(rpcErrConn as never), "m1")).resolves.toEqual({ error: "request timed out" });

    const listOut = [
      JSON.stringify({ Names: "redis", Image: "redis:7", Status: "Up 2 hours (healthy)" }),
      JSON.stringify({ Names: "worker", Image: "app:latest", Status: "Up 10 minutes (unhealthy)" }),
    ].join("\n");
    const okConn = { call: jest.fn(async () => ({ code: 0, stdout: b64(listOut), stderr: "" })) };
    await expect(readContainers(hcExec(okConn as never), "m1")).resolves.toEqual({
      list: [
        { name: "redis", image: "redis:7", up: "Up 2 hours", health: "healthy" },
        { name: "worker", image: "app:latest", up: "Up 10 minutes", health: "unhealthy" },
      ],
    });
  });

  it("returns null before first read, reads immediately when active, polls every CONTAINERS_EVERY, and stops when inactive or backgrounded", async () => {
    const appState = mockAppState("active");
    useMachines.getState().add(mkMachine("m1", "homelab"));
    useMachines.getState().add(mkMachine("m2", "laptop"));
    useMachines.getState().setState("m1", "connected");
    useMachines.getState().setState("m2", "connected");

    const m1Call = jest.fn(async () => ({
      code: 0,
      stdout: b64(JSON.stringify({ Names: "web", Image: "nginx:alpine", Status: "Up 3 hours" }) + "\n"),
      stderr: "",
    }));
    const m2Call = jest.fn(async () => ({ code: 127, stdout: "", stderr: b64("docker: not found\n") }));
    jest.spyOn(links, "service").mockImplementation((id) => ({ conn: { call: id === "m1" ? m1Call : m2Call } } as never));

    const h = await renderHook(({ active }: { active: boolean }) => useContainerReads(active), { initialProps: { active: false } });
    expect(h.result.current).toBeNull();
    expect(m1Call).not.toHaveBeenCalled();

    await h.rerender({ active: true });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(m1Call).toHaveBeenCalledTimes(1);
    expect(m2Call).toHaveBeenCalledTimes(1);
    expect(h.result.current).toEqual([
      { key: "m1", name: "homelab", list: [{ name: "web", image: "nginx:alpine", up: "Up 3 hours", health: null }] },
      { key: "m2", name: "laptop", missing: true },
    ]);

    // Polls again after CONTAINERS_EVERY.
    await act(async () => { jest.advanceTimersByTime(CONTAINERS_EVERY); await Promise.resolve(); await Promise.resolve(); });
    expect(m1Call).toHaveBeenCalledTimes(2);
    expect(m2Call).toHaveBeenCalledTimes(2);

    // Backgrounding stops polling; returning to foreground resumes.
    await act(async () => { appState.set("background"); });
    await act(async () => { jest.advanceTimersByTime(CONTAINERS_EVERY * 2); await Promise.resolve(); });
    expect(m1Call).toHaveBeenCalledTimes(2);

    await act(async () => { appState.set("active"); await Promise.resolve(); await Promise.resolve(); });
    expect(m1Call).toHaveBeenCalledTimes(3);

    // Deactivating stops polling.
    await h.rerender({ active: false });
    await act(async () => { jest.advanceTimersByTime(CONTAINERS_EVERY * 2); await Promise.resolve(); });
    expect(m1Call).toHaveBeenCalledTimes(3);
  });

  it("does not overlap container reads for one machine when a read is still in flight", async () => {
    mockAppState("active");
    useMachines.getState().add(mkMachine("m1", "homelab"));
    useMachines.getState().setState("m1", "connected");
    let resolveCall!: (v: unknown) => void;
    const call = jest.fn(() => new Promise((r) => { resolveCall = r; }));
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as never);

    const h = await renderHook(() => useContainerReads(true));
    expect(h.result.current).toBeNull();
    expect(call).toHaveBeenCalledTimes(1);

    await act(async () => { jest.advanceTimersByTime(CONTAINERS_EVERY * 2); });
    expect(call).toHaveBeenCalledTimes(1);
    expect(h.result.current).toBeNull();

    await act(async () => {
      resolveCall({ code: 0, stdout: "", stderr: "" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(h.result.current).toEqual([{ key: "m1", name: "homelab", list: [] }]);
  });
});
