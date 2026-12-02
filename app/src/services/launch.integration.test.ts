import { spawn, type ChildProcess } from "child_process";
import { HcConnection } from "@harns/core/hc/connection.js";
import { loginLine, loginShell, startIn } from "./launch";
import { PROGRAMS_PROBE, installedPrograms } from "./new-agent";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;
const decode = (b64?: string) => Buffer.from(b64 ?? "", "base64").toString("utf8");

maybe("starting programs the way a terminal would, against real hc", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("finds per-user installs (claude in ~/.local/bin) that hc's own PATH misses", async () => {
    const plain = await conn.call("machine.exec", { argv: ["sh", "-c", PROGRAMS_PROBE], timeout: 10 });
    const login = await conn.call("machine.exec", { argv: ["sh", "-c", loginShell(PROGRAMS_PROBE)], timeout: 10 });
    expect(installedPrograms(decode(login.stdout)).has("claude-code")).toBe(true);
    expect(installedPrograms(decode(login.stdout)).size).toBeGreaterThanOrEqual(installedPrograms(decode(plain.stdout)).size);
  });

  it("a terminal started with loginLine runs claude, arguments with spaces and quotes intact", async () => {
    const run = await conn.call("terminal.run", { line: loginLine(["claude", "--version"]), name: `harns-test-launch-${process.pid}`, no_parent: true, rm: false });
    try {
      let text = "";
      for (let i = 0; i < 40 && !/\d+\.\d+/.test(text); i++) { await new Promise((r) => setTimeout(r, 250)); text = (await conn.call("terminal.read", { terminal: run.address, lines: 0 }).catch(() => ({ text: "" }))).text ?? ""; }
      expect(text).toMatch(/\d+\.\d+\.\d+/);
      expect(text).not.toMatch(/No such file|not found/);
    } finally {
      await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
    }
    const echo = await conn.call("machine.exec", { argv: ["sh", "-c", loginShell(`exec ${["printf", "%s|", "a b", "it's"].map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(" ")}`)], timeout: 10 });
    expect(decode(echo.stdout)).toBe("a b|it's|");
  });

  it("a program started in ~ (and ~/sub) runs in the home folder, not failing to chdir", async () => {
    for (const cwd of ["~", "~/.config"]) {
      const run = await conn.call("terminal.run", { ...startIn(cwd, ["sh", "-c", "pwd; sleep 5"]), name: `harns-test-home-${process.pid}`, no_parent: true });
      try {
        let text = "";
        for (let i = 0; i < 20 && !/\//.test(text); i++) { await new Promise((r) => setTimeout(r, 250)); text = (await conn.call("terminal.read", { terminal: run.address, lines: 0 })).text ?? ""; }
        expect(text.trim().split("\n")[0]).toBe(cwd === "~" ? process.env.HOME : `${process.env.HOME}/.config`);
      } finally {
        await conn.call("terminal.kill", { terminal: run.address }).catch(() => {});
        await new Promise((r) => setTimeout(r, 300));
        await conn.call("terminal.rm", { terminal: run.address }).catch(() => {});
      }
    }
  });
});
