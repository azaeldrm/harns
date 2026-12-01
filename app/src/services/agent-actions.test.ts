import { closeSession, descendants } from "./agent-actions";

describe("closing a session", () => {
  const terminals = {
    t1: { address: "t1" },
    t2: { address: "t2", parent: "t1" },
    t3: { address: "t3", parent: "t2" },
    t4: { address: "t4" },
  };
  it("finds every terminal it started, deepest first", () => {
    expect(descendants("t1", terminals)).toEqual(["t3", "t2"]);
    expect(descendants("t4", terminals)).toEqual([]);
  });
  it("stops it and its terminals, waits for them to exit, then removes them all (nothing left in the tree)", async () => {
    const calls: string[] = [];
    const live = new Set(["t1", "t2", "t3"]);
    const conn = { call: jest.fn(async (method: string, p: any) => {
      calls.push(`${method} ${p.terminal}`);
      if (method === "terminal.kill") live.delete(p.terminal);
      if (method === "terminal.get") return { state: live.has(p.terminal) ? "live" : "finished" };
      return {};
    }) };
    await closeSession(conn, "t1", terminals, 1000);
    expect(calls.filter((c) => c.startsWith("terminal.kill")).sort()).toEqual(["terminal.kill t1", "terminal.kill t2", "terminal.kill t3"]);
    expect(calls.filter((c) => c.startsWith("terminal.rm"))).toEqual(["terminal.rm t3", "terminal.rm t2", "terminal.rm t1"]);
    expect(calls).not.toContain("terminal.kill t4");
  });
  it("removes it anyway when it won't exit in time", async () => {
    const conn = { call: jest.fn(async (method: string) => (method === "terminal.get" ? { state: "live" } : {})) };
    await closeSession(conn, "t4", terminals, 50);
    expect(conn.call).toHaveBeenCalledWith("terminal.rm", { terminal: "t4" });
  });
});
