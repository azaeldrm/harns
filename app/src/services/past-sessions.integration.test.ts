import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { readMachine } from "./past-sessions";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("past sessions against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("this machine lists at least one session with the fields resume needs; a second read starts from the newest", async () => {
    const kept = await readMachine(conn as never, "m1", {});
    expect(kept).not.toBeNull();
    const list = kept!.m1.items;
    expect(list.length).toBeGreaterThan(0);
    for (const s of list.slice(0, 5)) expect(s).toEqual(expect.objectContaining({ a: expect.any(String), id: expect.any(String), cwd: expect.any(String), path: expect.any(String), at: expect.any(Number) }));
    const again = await readMachine(conn as never, "m1", kept!);
    expect(again!.m1.items.length).toBe(list.length);
  }, 60_000);
});
