import { spawn, execFileSync } from "child_process";
import { MachineService, type TerminalsState } from "./machine-service";
import type { OpenTransport } from "./transport";

const host = process.env.HC_TEST_HOST;
const maybe = host ? describe : describe.skip;

/** Real hc on this machine (HC_TEST_HOST is where these run), through `hc connect` as a child process. */
const local: OpenTransport = async ({ onData, onClosed }) => {
  const p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
  p.stdout.on("data", (b: Buffer) => onData(new Uint8Array(b)));
  p.on("exit", () => onClosed("eof"));
  return { write: (bytes) => p.stdin.write(Buffer.from(bytes)), close: () => p.kill() };
};

maybe(`MachineService against real hc (${host})`, () => {
  it("connects and receives a snapshot with this machine's terminals", async () => {
    const states: string[] = [];
    let latest: TerminalsState | null = null;
    const svc = new MachineService(local, { onState: (s) => states.push(s), onTerminals: (t) => { latest = t; } });
    svc.start();
    for (let i = 0; i < 50 && !states.includes("connected"); i++) await new Promise((r) => setTimeout(r, 100));
    svc.stop();
    expect(states).toContain("connected");
    expect(Object.keys(latest!.terminals).length).toBeGreaterThanOrEqual(1);
    expect(Object.keys(latest!.terminals).every((a) => !a.includes("/"))).toBe(true);
  });

  it("a scratch terminal's created and removed events reach the store in under 2 s each (AC 11)", async () => {
    let latest: TerminalsState = { seq: 0, terminals: {} };
    const svc = new MachineService(local, { onState: () => {}, onTerminals: (t) => { latest = t; } });
    svc.start();
    for (let i = 0; i < 50 && latest.seq === 0; i++) await new Promise((r) => setTimeout(r, 100));
    const waitFor = async (pred: () => boolean) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > 5000) break; await new Promise((r) => setTimeout(r, 20)); } return Date.now() - t0; };
    const name = `harns-test-lat-${process.pid}`;
    const run = JSON.parse(execFileSync("hc", ["run", "--bg", "--no-parent", "--no-notify", "--name", name, "--", "bash", "--norc"]).toString());
    const createdMs = await waitFor(() => Boolean(latest.terminals[run.address]));
    execFileSync("hc", ["kill", run.address]);
    execFileSync("hc", ["rm", run.address]);
    const removedMs = await waitFor(() => !latest.terminals[run.address]);
    svc.stop();
    expect(createdMs).toBeLessThan(2000);
    expect(removedMs).toBeLessThan(2000);
  });
});
