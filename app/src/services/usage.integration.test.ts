import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { dailyUsage } from "@harns/core/model/token-usage.js";
import { readUsage } from "./usage";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("usage against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("this machine reports today's tokens for at least one harness", async () => {
    const slots = await readUsage(conn as never);
    const today = dailyUsage({ m: slots }, Date.now(), 14).at(-1);
    expect(Object.keys(slots).length).toBeGreaterThan(0);
    expect(today!.fresh).toBeGreaterThan(0); // this machine's agents have been working today
  }, 140_000);
});
