import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { agentActions } from "./agent-actions";
import { readStats } from "./machine-stats";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("sheets against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("rename and interrupt take effect on a scratch terminal", async () => {
    const run = await conn.call("terminal.run", { argv: ["bash", "--norc"], name: `harns-test-act-${process.pid}`, no_parent: true });
    try {
      const act = agentActions(conn, run.address);
      await act.rename("Renamed by harns");
      const got = await conn.call("terminal.get", { terminal: run.address });
      expect(got.labels["harns.title"]).toBe("Renamed by harns");
      await expect(act.interrupt()).resolves.toBeDefined();
      await act.pin(true);
      expect((await conn.call("terminal.get", { terminal: run.address })).labels["herdr.pinned"]).toBe("1");
    } finally {
      await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
    }
  });

  it("the machine probe returns CPU and memory in 0..100, and disks", async () => {
    const s = await readStats(conn);
    expect(s.cpu).toBeGreaterThanOrEqual(0);
    expect(s.cpu).toBeLessThanOrEqual(100);
    expect(s.memory).toBeGreaterThan(0);
    expect(s.memory).toBeLessThanOrEqual(100);
    expect(s.disks.length).toBeGreaterThan(0);
  });
});
