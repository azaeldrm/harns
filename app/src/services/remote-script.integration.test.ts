import { spawn, type ChildProcess } from "child_process";
import { rmSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { HcConnection } from "@harns/core/hc/connection.js";
import { execKept, fileFor } from "./remote-script";
import { READER_PROGRAM } from "./reading";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;
const decode = (b64?: string) => Buffer.from(b64 ?? "", "base64").toString("utf8");

maybe("programs kept on the machine, against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  const calls: { method: string; bytes: number }[] = [];
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    const c = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => c.receive(new Uint8Array(b)));
    await c.hello();
    conn = { call: (method: string, params: any, ms?: number) => { calls.push({ method, bytes: JSON.stringify(params).length }); return c.call(method, params, ms); } } as any;
  });
  afterAll(() => p.kill());

  it("installs a program once, then runs it sending only its arguments; reinstalls when the file is gone", async () => {
    const program = `import sys;print("kept", *sys.argv[1:])  # ${process.pid}`;
    const file = join(homedir(), fileFor("harns-test", program));
    rmSync(file, { force: true });
    const a = await execKept(conn, "harns-test", program, ["one", "two words"], 10, 20_000);
    expect(decode(a.stdout).trim()).toBe("kept one two words");
    calls.length = 0;
    const b = await execKept(conn, "harns-test", program, ["again"], 10, 20_000);
    expect(decode(b.stdout).trim()).toBe("kept again");
    expect(calls.length).toBe(1);
    rmSync(file, { force: true });
    const c = await execKept(conn, "harns-test", program, ["back"], 10, 20_000);
    expect(decode(c.stdout).trim()).toBe("kept back");
    rmSync(file, { force: true });
  });

  it("the session reader runs kept: a read sends a few hundred bytes, not the 24 KB reader", async () => {
    await execKept(conn, "reader", READER_PROGRAM, ["--help"], 15, 20_000);
    calls.length = 0;
    await execKept(conn, "reader", READER_PROGRAM, ["--help"], 15, 20_000);
    expect(calls).toHaveLength(1);
    expect(calls[0].bytes).toBeLessThan(1000);
    expect(READER_PROGRAM.length).toBeGreaterThan(20_000);
  });
});
