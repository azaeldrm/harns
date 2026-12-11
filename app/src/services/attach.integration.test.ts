import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { AttachSession } from "./attach";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("attach against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("typing `echo ok` into a scratch bash comes back on the stream", async () => {
    const run = await conn.call("terminal.run", { argv: ["bash", "--norc"], name: `harns-test-att-${process.pid}`, no_parent: true });
    let seen = "";
    const s = new AttachSession(() => conn as never, run.address, { feed: (b64) => { seen += Buffer.from(b64, "base64").toString(); } });
    try {
      await new Promise((r) => setTimeout(r, 600));
      await s.open();
      s.input("echo o$((0))k\r");
      for (let i = 0; i < 40 && !/o0k/.test(seen); i++) await new Promise((r) => setTimeout(r, 100));
      expect(seen).toContain("o0k");
      // a resize after attaching reaches hc (RESIZE is a u16 pair; a u32 pair was silently ignored)
      s.resize(101, 33);
      await new Promise((r) => setTimeout(r, 800));
      const t = await conn.call("terminal.get", { terminal: run.address });
      expect([t.cols, t.rows]).toEqual([101, 33]);
      // another viewer sizes the pty for itself; reclaim's RESIZE, with the same size as before, takes it back
      const desktop = new AttachSession(() => conn as never, run.address, { feed: () => {} }, undefined, { cols: 150, rows: 50 });
      await desktop.open();
      await new Promise((r) => setTimeout(r, 800));
      const taken = await conn.call("terminal.get", { terminal: run.address });
      expect([taken.cols, taken.rows]).toEqual([150, 50]);
      s.reclaim();
      await new Promise((r) => setTimeout(r, 800));
      const back = await conn.call("terminal.get", { terminal: run.address });
      expect([back.cols, back.rows]).toEqual([101, 33]);
      await desktop.close();
    } finally {
      await s.close();
      await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
    }
  });
});
