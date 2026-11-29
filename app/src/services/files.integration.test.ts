import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { changes, readFile } from "./files";
import { upload } from "./uploads";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("files and uploads against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("a file put beside a terminal lands with its name and reads back the same", async () => {
    const run = await conn.call("terminal.run", { argv: ["bash", "--norc"], name: `harns-test-put-${process.pid}`, no_parent: true });
    try {
      const body = "# hello from harns\n\nline two\n";
      const r = await upload(conn as never, run.address, { name: "note.md", base64: Buffer.from(body).toString("base64"), bytes: body.length, isImage: false });
      expect(r.path).toMatch(/note(-\d+)?\.md$/);
      expect(r.bytes).toBe(body.length);
      expect(await readFile(conn as never, r.path)).toBe(body);
    } finally {
      await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
    }
  });

  it("lists this repo's working-tree changes with git", async () => {
    const list = await changes(conn as never, process.cwd());
    expect(Array.isArray(list)).toBe(true);
    for (const c of list) expect(c).toEqual(expect.objectContaining({ path: expect.any(String), status: expect.any(String) }));
  });
});
