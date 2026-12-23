import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { PHONE_PROBE, choosesFolder, folderOptions, installedPrograms, otherPrograms, spaceFor, startArgv, startAgent, startOther } from "./new-agent";

describe("new agent", () => {
  it("folders: deduplicated, most recent first, ~ last", () => {
    const terms = [{ cwd: "/srv/work/ripple", created_ms: 10 }, { foreground: { cwd: "/srv/hilltop/docker" }, created_ms: 30 }, { cwd: "/srv/work/ripple", created_ms: 20 }];
    expect(folderOptions(terms, [{ cwd: "/srv/work/harns", at: 25 }])).toEqual(["/srv/hilltop/docker", "/srv/work/harns", "/srv/work/ripple", "~"]);
  });
  it("Hermes works in its own folder (a container's), so no folder is asked for; the others work where they start", () => {
    expect(choosesFolder("hermes")).toBe(false);
    expect(["claude-code", "codex", "pi", "opencode", "antigravity"].map((p) => choosesFolder(p as any))).toEqual([true, true, true, true, true]);
  });
  it("installed programs from `command -v`; missing ones are absent", () => {
    expect([...installedPrograms("claude\npi\n")]).toEqual(["claude-code", "pi"]);
    expect([...installedPrograms("agy\n")]).toEqual(["antigravity"]);
  });
  it("This phone's own folder is searched for agents harns doesn't know; tools and files that aren't programs don't count", () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "harns-own-")), bin = path.join(home, ".local/bin");
    try {
      const probe = () => execFileSync("/bin/sh", ["-c", PHONE_PROBE], { env: { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
      expect(otherPrograms(probe())).toEqual([]); // no such folder yet
      mkdirSync(bin, { recursive: true });
      for (const f of ["crush", "pi", "npm"]) writeFileSync(path.join(bin, f), "#!/bin/sh\n", { mode: 0o755 });
      writeFileSync(path.join(bin, "notes"), "", { mode: 0o644 });
      symlinkSync("crush", path.join(bin, "a b")); // npm installs links
      expect(otherPrograms(probe())).toEqual(["a b", "crush"]);
      expect(installedPrograms(probe()).has("pi")).toBe(true);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it("an agent harns doesn't know runs in the folder under its own name, and a shell keeps its last words on screen", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "harns-own-"));
    try {
      writeFileSync(path.join(home, "my agent"), "#!/bin/sh\necho failed in $PWD; exit 1\n", { mode: 0o755 });
      const conn = { call: jest.fn(async (_m: string, _p: any) => ({ address: "t9" })) };
      expect(await startOther(conn as never, { command: "my agent", cwd: home, space: "sp1" })).toBe("t9");
      const { line, cwd, labels } = conn.call.mock.calls[0][1];
      expect([cwd, labels]).toEqual([home, { "herdr.space": "sp1", "harns.title": "my agent" }]);
      const out = execFileSync("/bin/sh", ["-c", line], { cwd, env: { ...process.env, HOME: home, SHELL: "/bin/sh", PATH: `${home}:/usr/bin:/bin` }, input: "echo then a shell\n", encoding: "utf8" });
      expect(out).toBe(`failed in ${home}\nthen a shell\n`);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it("Claude Code and Codex take the first message as an argument; Pi gets it typed", () => {
    expect(startArgv("claude-code", " Add a dark-mode toggle ")).toEqual(["claude", "Add a dark-mode toggle"]);
    expect(startArgv("pi", "hello")).toEqual(["pi"]);
    expect(startArgv("codex", "")).toEqual(["codex"]);
  });
  it("Antigravity takes the first message after -i (a bare prompt is an error), and starts plain without one", () => {
    expect(startArgv("antigravity", " Fix the build ")).toEqual(["agy", "-i", "Fix the build"]);
    expect(startArgv("antigravity", "")).toEqual(["agy"]);
  });
  it("a first message on Antigravity's command line isn't typed again", async () => {
    const calls: string[] = [];
    const conn = { call: jest.fn(async (m: string) => { calls.push(m); return m === "terminal.run" ? { address: "t9" } : {}; }) };
    await startAgent(conn, { program: "antigravity", cwd: "/tmp", message: "Fix the build", space: "sp1" });
    expect(calls).toEqual(["terminal.run"]);
  });
  it("joins the machine's most recent herdr space, else makes one", () => {
    expect(spaceFor([{ labels: { "herdr.space": "sp1" }, created_ms: 1 }, { labels: { "herdr.space": "sp2" }, created_ms: 9 }])).toBe("sp2");
    expect(spaceFor([], () => "abc")).toBe("spabc");
  });
  it("a typed first message waits for the agent to report in, then sends", async () => {
    const calls: string[] = [];
    let gets = 0;
    const conn = { call: jest.fn(async (m: string) => { calls.push(m); if (m === "terminal.run") return { address: "t9" }; if (m === "terminal.get") return ++gets > 1 ? { status: { state: "idle" } } : {}; return {}; }) };
    expect(await startAgent(conn, { program: "pi", cwd: "/tmp", message: "hello", space: "sp1" })).toBe("t9");
    expect(calls).toEqual(["terminal.run", "terminal.get", "terminal.get", "terminal.send"]);
  });
});
