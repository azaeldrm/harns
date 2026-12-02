import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { execSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { changes, fileDiff, readFile } from "./files";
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

  it("a scratch repo's one change lists with its counts and diff; a plain folder says it isn't a repository", async () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), "harns-test-repo-"));
    try {
      execSync("git init -q && printf 'one\\ntwo\\n' > notes.md && git add . && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: repo });
      writeFileSync(path.join(repo, "notes.md"), "one\nTWO\nthree\n");
      expect(await changes(conn as never, repo)).toEqual([{ path: "notes.md", status: "M", added: 2, removed: 1 }]);
      const hunks = await fileDiff(conn as never, repo, "notes.md");
      expect(hunks[0].lines.map((l) => l.kind + l.text)).toEqual([" one", "-two", "+TWO", "+three"]);
      rmSync(path.join(repo, ".git"), { recursive: true, force: true });
      await expect(changes(conn as never, repo)).rejects.toMatchObject({ code: "not_git" });
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });
});
