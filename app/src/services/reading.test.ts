jest.mock("./transcript-cache", () => ({ loadCached: jest.fn(() => null), saveRead: jest.fn() }));
import { saveRead } from "./transcript-cache";
import { SessionReader } from "./reading";

const target = { machineId: "m1", address: "t1", program: "claude-code", pid: 1, createdMs: 5, cwd: "/srv", peers: 0 };
const out = (text: string) => ({ code: 0, stdout: btoa(text), stderr: "" });

describe("SessionReader", () => {
  it("a read that finishes after the view closed saves and shows nothing (R6)", async () => {
    let reply: (v: any) => void = () => {};
    const conn = { call: jest.fn(() => new Promise((r) => { reply = r; })) };
    const onUpdate = jest.fn();
    const r = new SessionReader(target, () => conn, {} as any, onUpdate);
    const reading = r.read();
    r.close();
    reply(out("PATH|%2Fp.jsonl\nOFFSET|10\nRESET\nM|user||hi\n"));
    await reading;
    expect(saveRead).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("when several sessions could be the terminal's, it sends the reader the screen and shows the one it picks", async () => {
    const calls: any[] = [];
    const conn = { call: jest.fn(async (method: string, params: any) => {
      calls.push([method, params]);
      if (method === "terminal.read") return { text: "❯ check the disk" };
      const args: string[] = params.argv;
      return args.includes("--screen") ? out("PATH|%2Fdb%23s2\nRESET\nM|user||check the disk\n") : out("NEED|screen\nNOTE|Finding this Hermes conversation%E2%80%A6\n");
    }) };
    const onUpdate = jest.fn();
    const r = new SessionReader({ ...target, program: "hermes", peers: 1 }, () => conn, {} as any, onUpdate);
    await r.read();
    expect(calls.find(([m]) => m === "terminal.read")?.[1]).toEqual({ terminal: "t1", lines: 40 });
    const sent: string[] = calls.filter(([m]) => m === "machine.exec").pop()[1].argv;
    expect(sent[sent.indexOf("--screen") + 1]).toBe("❯ check the disk");
    expect(onUpdate.mock.calls.pop()[0]).toMatchObject({ path: "/db#s2", messages: [expect.objectContaining({ role: "user" })] });
  });
});
