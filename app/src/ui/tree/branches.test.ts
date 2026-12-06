import { branchScript, parseBranches } from "./branches";

describe("branches", () => {
  it("quotes folders safely, including ones with quotes", () => {
    expect(branchScript(["/srv/code/murmur", "/tmp/it's"])).toContain(`'/tmp/it'\\''s'`);
  });
  it("parses dir<TAB>branch lines, ignoring the rest", () => {
    expect(parseBranches("/srv/code/murmur\tmain\n/srv/homelab/docker\tmaster\ngarbage\n")).toEqual({ "/srv/code/murmur": "main", "/srv/homelab/docker": "master" });
  });
});

describe("context bars read from the agents' own logs", () => {
  const { contextTargets } = require("./context");
  it("reads every live agent the reader knows, briefly, each with its peers counted", () => {
    const terminals = {
      t1: { address: "t1", state: "live", pid: 11, created_ms: 1000, cwd: "/a", status: { app: "claude-code" } },
      t2: { address: "t2", state: "live", pid: 12, created_ms: 2000, cwd: "/b", status: { app: "claude-code" } },
      t3: { address: "t3", state: "live", pid: 13, created_ms: 3000, cwd: "/c", foreground: { name: "bash" } },
      t4: { address: "t4", state: "finished", pid: 14, created_ms: 4000, cwd: "/d", status: { app: "codex" } },
    };
    const targets = contextTargets("homelab", terminals);
    expect(targets.map((t: any) => t.address)).toEqual(["t1", "t2"]);
    expect(targets[0].args).toContain("--brief");
    expect(targets[0].args.join(" ")).toContain("--peers 1");
  });
});
