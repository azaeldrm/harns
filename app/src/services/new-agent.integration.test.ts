import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("starting a program against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("terminal.run in /tmp with a space label, then a first message typed, shows its output", async () => {
    const run = await conn.call("terminal.run", { argv: ["bash", "--norc"], cwd: "/tmp", labels: { "herdr.space": "sptest" }, name: `harns-test-new-${process.pid}`, no_parent: true });
    try {
      await new Promise((r) => setTimeout(r, 600));
      await conn.call("terminal.send", { terminal: run.address, text: "echo star$((0))ted; pwd" });
      await new Promise((r) => setTimeout(r, 4500));
      const screen = (await conn.call("terminal.read", { terminal: run.address, lines: 0 })).text;
      expect(screen).toContain("star0ted");
      expect(screen).toContain("/tmp");
      expect((await conn.call("terminal.get", { terminal: run.address })).labels["herdr.space"]).toBe("sptest");
    } finally {
      await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
    }
  });
});
