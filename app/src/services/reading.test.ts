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
});
