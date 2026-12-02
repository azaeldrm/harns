import { spawn, execFileSync, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { programOf } from "@harns/core/model/agents.js";
import { SessionReader } from "./reading";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("reading a real session", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("reads a live Claude Code session's messages, then continues from the offset without repeating them", async () => {
    const all = (await conn.call("terminal.list", {})).terminals.filter((t: any) => !t.address.includes("/"));
    const claude = all.filter((t: any) => programOf(t) === "claude-code");
    expect(claude.length).toBeGreaterThan(0);
    const t = claude[0];
    const updates: any[] = [];
    const r = new SessionReader({ machineId: "local", address: t.address, program: "claude-code", pid: t.pid, createdMs: t.created_ms, cwd: t.cwd, peers: claude.length - 1 },
      () => conn, null, (u) => updates.push(u));
    expect(await r.read()).toBe(true);
    const first = updates.at(-1);
    expect(first.path).toMatch(/\.jsonl$/);
    expect(first.messages.length).toBeGreaterThan(0);
    const n = first.messages.length;
    await r.read();
    expect(updates.at(-1).messages.length).toBeGreaterThanOrEqual(n);
    expect(updates.at(-1).messages.length - n).toBeLessThan(10); // only what the agent wrote since, never the whole session again
  });
});
