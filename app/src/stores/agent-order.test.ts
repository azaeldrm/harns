import { ORDER_TTL_MS } from "@harns/core/model/agent-order.js";
import { memoryBacking } from "@/storage/backing";
import { createAgentOrderStore } from "./agent-order";
import { useAgentOrder, useTerminals } from "./index";

const term = (
  address: string,
  created_ms: number,
  state: string,
  extra: Record<string, unknown> = {},
) => ({
  address,
  created_ms,
  state: "live",
  status: { app: "claude-code", state },
  cwd: "/w",
  ...extra,
});

describe("agent order store", () => {
  it("seeds newest-first, rises on new/blocked/finished, and persists across restarts", () => {
    const backing = memoryBacking();
    const store = createAgentOrderStore(backing);

    store.getState().trackMachines({
      m1: {
        seq: 1,
        terminals: {
          t1: term("t1", 100, "working"),
          t2: term("t2", 200, "idle"),
          t3: term("t3", 300, "idle"),
          sub: term("sub", 250, "blocked", { parent: "t2" }),
          sh: { address: "sh", created_ms: 400, state: "live", foreground: { name: "bash" } },
        },
      },
    }, 1000);

    // top-level agents only, newest first (sub-agent and shell excluded)
    expect(store.getState().order).toEqual(["m1/t3@300", "m1/t2@200", "m1/t1@100"]);

    // t1 finishes (working -> done) and rises to top
    store.getState().trackMachines({
      m1: {
        seq: 2,
        terminals: {
          t1: term("t1", 100, "done"),
          t2: term("t2", 200, "idle"),
          t3: term("t3", 300, "idle"),
        },
      },
    }, 2000);
    expect(store.getState().order).toEqual(["m1/t1@100", "m1/t3@300", "m1/t2@200"]);

    // viewing t1 (done -> idle) does not rise; t2 becoming blocked rises to top
    store.getState().trackMachines({
      m1: {
        seq: 3,
        terminals: {
          t1: term("t1", 100, "idle"),
          t2: term("t2", 200, "blocked"),
          t3: term("t3", 300, "idle"),
        },
      },
    }, 3000);
    expect(store.getState().order).toEqual(["m1/t2@200", "m1/t1@100", "m1/t3@300"]);

    // simulated restart over the same MMKV backing keeps order and changed states
    const restarted = createAgentOrderStore(backing);
    expect(restarted.getState().order).toEqual(["m1/t2@200", "m1/t1@100", "m1/t3@300"]);
    expect(restarted.getState().changed["m1/t2@200"]?.s).toBe("blocked");
  });

  it("keys sessions by machine/address@created so a reused address starts fresh at the top", () => {
    const store = createAgentOrderStore(memoryBacking());
    store.getState().trackMachines({
      m1: { seq: 1, terminals: { t1: term("t1", 100, "idle"), t2: term("t2", 200, "idle") } },
    }, 1000);
    expect(store.getState().order).toEqual(["m1/t2@200", "m1/t1@100"]);

    // t1 restarts at the same address with a new created_ms
    store.getState().trackMachines({
      m1: { seq: 2, terminals: { t1: term("t1", 999, "working"), t2: term("t2", 200, "idle") } },
    }, 2000);
    expect(store.getState().order).toEqual(["m1/t1@999", "m1/t2@200", "m1/t1@100"]);
  });

  it("moves within a machine, refuses cross-machine moves, persists, and prunes vanished entries after 30 days", () => {
    const backing = memoryBacking();
    const store = createAgentOrderStore(backing);
    store.getState().trackMachines({
      m1: { seq: 1, terminals: { t1: term("t1", 100, "idle"), t2: term("t2", 200, "idle") } },
      m2: { seq: 1, terminals: { t9: term("t9", 300, "idle") } },
    }, 1000);

    // cross-machine move is ignored
    const before = store.getState().order;
    store.getState().move("m1/t1@100", "m2/t9@300", false);
    expect(store.getState().order).toEqual(before);

    // within-machine move updates and persists
    store.getState().move("m1/t1@100", "m1/t2@200", false);
    const reordered = store.getState().order;
    expect(reordered.indexOf("m1/t1@100")).toBeLessThan(reordered.indexOf("m1/t2@200"));
    expect(createAgentOrderStore(backing).getState().order).toEqual(reordered);

    // vanished m2/t9@300 stays within 30 days and drops after 30 days
    store.getState().trackMachines({
      m1: { seq: 2, terminals: { t1: term("t1", 100, "idle"), t2: term("t2", 200, "idle") } },
    }, 1000 + ORDER_TTL_MS);
    expect(store.getState().order).toContain("m2/t9@300");

    store.getState().trackMachines({
      m1: { seq: 3, terminals: { t1: term("t1", 100, "idle"), t2: term("t2", 200, "idle") } },
    }, 1000 + ORDER_TTL_MS + 1);
    expect(store.getState().order).not.toContain("m2/t9@300");
  });

  it("tracks terminal store updates automatically even when no screen is mounted", () => {
    useAgentOrder.setState({ order: [], changed: {} });
    useTerminals.setState({ byMachine: {}, logged: {} });

    useTerminals.getState().set("m1", {
      seq: 1,
      terminals: {
        t1: term("t1", 100, "working"),
        t2: term("t2", 200, "idle"),
      },
    });
    expect(useAgentOrder.getState().order).toEqual(["m1/t2@200", "m1/t1@100"]);

    useTerminals.getState().set("m1", {
      seq: 2,
      terminals: {
        t1: term("t1", 100, "done"),
        t2: term("t2", 200, "idle"),
      },
    });
    expect(useAgentOrder.getState().order).toEqual(["m1/t1@100", "m1/t2@200"]);

    useTerminals.setState({ byMachine: {}, logged: {} });
    useAgentOrder.setState({ order: [], changed: {} });
  });
});
