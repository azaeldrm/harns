import { choosesFolder, folderOptions, installedPrograms, spaceFor, startArgv, startAgent } from "./new-agent";

describe("new agent", () => {
  it("folders: deduplicated, most recent first, ~ last", () => {
    const terms = [{ cwd: "/srv/code/murmur", created_ms: 10 }, { foreground: { cwd: "/srv/homelab/docker" }, created_ms: 30 }, { cwd: "/srv/code/murmur", created_ms: 20 }];
    expect(folderOptions(terms, [{ cwd: "/srv/code/harns", at: 25 }])).toEqual(["/srv/homelab/docker", "/srv/code/harns", "/srv/code/murmur", "~"]);
  });
  it("Hermes works in its own folder (a container's), so no folder is asked for; the others work where they start", () => {
    expect(choosesFolder("hermes")).toBe(false);
    expect(["claude-code", "codex", "pi", "opencode", "antigravity"].map((p) => choosesFolder(p as any))).toEqual([true, true, true, true, true]);
  });
  it("installed programs from `command -v`; missing ones are absent", () => {
    expect([...installedPrograms("claude\npi\n")]).toEqual(["claude-code", "pi"]);
    expect([...installedPrograms("agy\n")]).toEqual(["antigravity"]);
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
