import { BridgeError, countSessions, folderFor, hcNameFor, listSessions, machineFor, machineNamed, parseArgs, pickSessions, pointing, programFor, recentTurns, resolve, screenText, search, turnsOf, under, type Machine } from "./bridge-model";

const machines: Machine[] = [
  { id: "azael-samsung", name: "azael-samsung", state: "connected" },
  { id: "homelab-compute", name: "homelab-compute", state: "connected" },
];
const agent = (address: string, title: string, state: string, more: object = {}) => ({ address, title, created_ms: 1, status_ms: 1, state: "live", status: { app: "claude-code", state }, cwd: "/srv/code/harns", ...more });
const by = (...lists: any[][]) => Object.fromEntries(lists.map((ts, i) => [machines[i].id, { terminals: Object.fromEntries(ts.map((t) => [t.address, t])) }]));
const caught = (fn: () => unknown): BridgeError => { try { fn(); } catch (e) { return e as BridgeError; } throw new Error("didn't throw"); };
const ids = (l: { s: { id: string } }[]) => l.map(({ s }) => s.id);

const fleet = by(
  [agent("t1", "Fix the login page", "idle"), agent("t2", "Orchestrate release", "working", { template: "orchestrator" }), agent("t3", "", "blocked", { parent: "t2", name: "release-notes", template: "worker" }), agent("t4", "", "working", { parent: "t3", name: "spellcheck" })],
  [agent("t1", "Login API", "working"), agent("t7", "Murmur bench", "done", { turn: 2, cwd: "/srv/code/aegon" }), { address: "t9", created_ms: 1, state: "live", foreground: { name: "bash", cwd: "/home/azael" } }, agent("t10", "Old", "idle", { state: "finished" })],
);
const all = listSessions(machines, fleet, "homelab-compute/t7");
const get = (id: string) => all.find(({ s }) => s.id === id)!.s;

describe("sessions", () => {
  it("lists every live session of every machine, sub-agents too", () => {
    expect(ids(all).sort()).toEqual(["azael-samsung/t1", "azael-samsung/t2", "azael-samsung/t3", "azael-samsung/t4", "homelab-compute/t1", "homelab-compute/t7", "homelab-compute/t9"]);
  });

  it("has the shape Hoxus reads", () => {
    expect(get("homelab-compute/t7")).toEqual({
      id: "homelab-compute/t7", machineId: "homelab-compute", machine: "homelab-compute", address: "t7", title: "Murmur bench", app: "claude-code", status: "done",
      cwd: "/srv/code/aegon", active: true, deepLink: "harns://agent/homelab-compute/t7",
    });
    expect(get("homelab-compute/t9")).toMatchObject({ app: "bash", status: "shell", title: "bash", active: false });
  });

  it("a parent counts all its descendants and names those working or blocked", () => {
    expect(get("azael-samsung/t2")).toMatchObject({ subAgents: 2, activeSubAgents: [{ id: "azael-samsung/t3", status: "blocked" }, { id: "azael-samsung/t4", status: "working" }] });
    expect(get("azael-samsung/t3")).toMatchObject({ parent: "azael-samsung/t2", title: "release-notes", subAgents: 1 });
  });

  it("titles as the tree: the person's name for it, the conversation's, the terminal's, the program's", () => {
    const title = (more: object) => listSessions(machines, by([agent("t1", "", "idle", more)]), null)[0].s.title;
    expect(title({ labels: { "harns.title": "Mine" }, loggedTitle: "Logged", name: "given" })).toBe("Mine");
    expect(title({ loggedTitle: "Logged", name: "given" })).toBe("Logged");
    expect(title({ name: "given" })).toBe("given");
    expect(title({})).toBe("Claude Code");
  });

  it("a child whose parent ended is a main session, and parents in a circle end", () => {
    const s = listSessions(machines, by([agent("t1", "", "idle", { state: "finished" }), agent("t2", "Orphan", "idle", { parent: "t1" }), agent("t5", "", "idle", { parent: "t6" }), agent("t6", "", "idle", { parent: "t5" })]), null);
    expect(s[0].s.parent).toBeUndefined();
    expect(s[1].s.subAgents).toBe(1);
  });

  it("agents and plain terminals under a session are counted apart, the terminals named", () => {
    const sh = (address: string, parent: string, more: object = {}) => ({ address, parent, created_ms: 1, state: "live", status: null, argv: ["/bin/sh", "-c", "x"], cwd: "/srv/www", ...more });
    const of = (...ts: any[]) => listSessions(machines, by(ts), null)[0].s;
    const s = of(agent("t1", "Lead", "idle"), agent("t2", "Helper", "working", { parent: "t1" }), agent("t3", "", "idle", { parent: "t2" }),
      sh("t4", "t1", { name: "gallery-serve", foreground: { name: "python3", cwd: "/srv/www" } }), sh("t5", "t2"), sh("t6", "t1", { state: "finished" }));
    expect(s).toMatchObject({ subAgents: 2, activeSubAgents: [{ id: "azael-samsung/t2" }], shells: 2 });
    expect([...s.childShells!].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([
      { id: "azael-samsung/t4", address: "t4", name: "gallery-serve", app: "python3", cwd: "/srv/www" },
      { id: "azael-samsung/t5", address: "t5", app: "sh", cwd: "/srv/www" },
    ]);
    const only = of(agent("t1", "Lead", "idle"), ...Array.from({ length: 12 }, (_, i) => sh(`t${i + 10}`, "t1")));
    expect(only).toMatchObject({ shells: 12 });
    expect(only.childShells).toHaveLength(10);
    expect(only).not.toHaveProperty("subAgents");
    expect(of(agent("t1", "Alone", "idle"))).not.toHaveProperty("shells");
  });

  it("a plain terminal is only what hc says: never a harns label, a logged title or what's on its screen", () => {
    const shell = (more: object) => listSessions(machines, by([{ address: "t2c2", created_ms: 1, state: "live", status: null, argv: ["sh", "-c", "python3 serve.py"], cwd: "/srv/www", title: "screen title", loggedTitle: "Logged", labels: { "harns.title": "Mine" }, parent: "t22n", template: null, ...more }]), null)[0].s;
    expect(shell({ name: "gallery-serve", foreground: { name: "sh", cwd: "/srv/www" } })).toEqual({
      id: "azael-samsung/t2c2", machineId: "azael-samsung", machine: "azael-samsung", address: "t2c2", title: "gallery-serve", name: "gallery-serve", app: "sh", status: "shell",
      cwd: "/srv/www", parent: "azael-samsung/t22n", active: false, deepLink: "harns://agent/azael-samsung/t2c2",
    });
    const bare = shell({ name: null, foreground: { name: "bash", cwd: "/srv" } });
    expect(bare).toMatchObject({ title: "bash", app: "bash", cwd: "/srv" });
    expect(bare).not.toHaveProperty("name");
    expect(shell({ foreground: null, argv: ["/usr/bin/python3", "x.py"] })).toMatchObject({ title: "python3", app: "python3" });
  });

  it("an agent's name is hc's alone, and its title comes only from what hc or its harness recorded", () => {
    const s = (more: object) => listSessions(machines, by([agent("t1", "", "idle", { title: "", ...more })]), null)[0].s;
    expect(s({})).toMatchObject({ title: "Claude Code", app: "claude-code" });
    expect(s({})).not.toHaveProperty("name");
    expect(s({ labels: { "harns.title": "Mine" }, name: "hc-name" })).toMatchObject({ title: "Mine", name: "hc-name" });
    expect(s({ title: "\u2733 Claude Code - Fix login" })).toMatchObject({ title: "Fix login" });
    expect(s({ status: { app: "my-bot", state: "working" }, foreground: { name: "node" }, name: "bot-1" })).toMatchObject({ app: "my-bot", name: "bot-1" });
  });

  it("says when a machine's sessions are only what harns last saw", () => {
    expect(listSessions([{ ...machines[0], state: "offline" }], fleet, null)[0].s.stale).toBe(true);
    expect(get("azael-samsung/t1").stale).toBeUndefined();
  });

  it("counts", () => {
    expect(countSessions(all)).toEqual({ total: 6, primary: 4, subAgents: 2, working: 3, blocked: 1, done: 1, idle: 1, error: 0, shells: 1 });
  });
});

describe("list", () => {
  it("without a query: main sessions, the most urgent first, whatever their machine", () => {
    expect(ids(pickSessions(all, {}))).toEqual(["azael-samsung/t2", "homelab-compute/t1", "homelab-compute/t7", "azael-samsung/t1"]);
    expect(pickSessions(all, { include_sub_agents: true })).toHaveLength(6);
  });

  it("a filter for work going on reaches sub-agents by itself", () => {
    expect(ids(pickSessions(all, { status_filter: "blocked" }))).toEqual(["azael-samsung/t3"]);
    expect(pickSessions(all, { status_filter: "working" })).toHaveLength(3);
    expect(ids(pickSessions(all, { status_filter: "attention" }))).toEqual(["azael-samsung/t3", "homelab-compute/t7"]);
    expect(ids(pickSessions(all, { status_filter: "working", include_sub_agents: false }))).not.toContain("azael-samsung/t4");
  });

  it("takes every filter it names and refuses the rest, saying what to use", () => {
    for (const status_filter of ["all", "attention", "working", "blocked", "done", "idle", "error", "shell"]) expect(() => pickSessions(all, { status_filter })).not.toThrow();
    for (const status_filter of ["busy", "running", "Working"]) {
      const e = caught(() => pickSessions(all, { status_filter }));
      expect(e.code).toBe("invalid_args");
      for (const f of ["all", "attention", "working", "blocked", "done", "idle", "error", "shell"]) expect(e.message).toContain(f);
    }
    expect(caught(() => pickSessions(all, { status_filter: "running" })).message).toMatch(/use "working".*or "all"/);
  });

  it("has plain terminals only when asked for, with a query too", () => {
    const shell = "homelab-compute/t9";
    expect(ids(pickSessions(all, { include_sub_agents: true }))).not.toContain(shell);
    expect(ids(pickSessions(all, { include_shells: true })).pop()).toBe(shell);
    expect(ids(pickSessions(all, { status_filter: "shell" }))).toEqual([shell]);
    expect(ids(pickSessions(all, { status_filter: "idle", include_shells: true }))).toEqual(["azael-samsung/t1"]);
    expect(pickSessions(all, { query: "bash" })).toEqual([]);
    expect(ids(pickSessions(all, { query: "bash", include_shells: true }))).toEqual([shell]);
    expect(ids(pickSessions(all, { query: "bash", status_filter: "shell" }))).toEqual([shell]);
  });

  it("an agent started from a plain terminal is a main session; a terminal an agent started is still a shell", () => {
    const sh = (address: string, more: object = {}) => ({ address, created_ms: 1, state: "live", foreground: { name: "bash" }, ...more });
    const l = listSessions(machines, by([sh("t1"), agent("t2", "From a shell", "idle", { parent: "t1" }), agent("t3", "Its helper", "idle", { parent: "t2" }), sh("t4", { parent: "t2" }), agent("t5", "Through a shell", "idle", { parent: "t4" })]), null);
    expect(ids(pickSessions(l, {}))).toEqual(["azael-samsung/t2"]);
    expect(ids(pickSessions(l, { status_filter: "shell" }))).toEqual(["azael-samsung/t1", "azael-samsung/t4"]);
    expect(ids(pickSessions(l, { include_shells: true })).sort()).toEqual(["azael-samsung/t1", "azael-samsung/t2", "azael-samsung/t4"]); // every shell, nested too
    expect(pickSessions(l, { include_shells: true, include_sub_agents: false })).toHaveLength(3);
    expect(countSessions(l)).toMatchObject({ total: 3, primary: 1, subAgents: 2, shells: 2 });
  });

  it("the sub-tree of a session is all under it, at any depth, and not itself", () => {
    expect(ids(under(all, "azael-samsung/t2"))).toEqual(["azael-samsung/t3", "azael-samsung/t4"]);
    expect(ids(pickSessions(under(all, "azael-samsung/t2"), { include_sub_agents: false }, true))).toEqual(["azael-samsung/t3", "azael-samsung/t4"]);
    expect(under(all, "homelab-compute/t7")).toEqual([]);
  });

  it("tells an address from a name", () => {
    for (const a of ["t7", "T2c2", "homelab-compute/t7", "Homelab Compute/t7"]) expect(pointing(a)).toEqual({ terminal: a });
    for (const q of ["release", "tests", "t shirt", "feat/tests"]) expect(pointing(q)).toEqual({ query: q });
  });

  it("a query searches sub-agents on every machine, even when told to leave them out", () => {
    expect(ids(pickSessions(all, { query: "spellcheck", include_sub_agents: false }))).toEqual(["azael-samsung/t4"]);
    expect(ids(pickSessions(all, { query: "login" }))).toEqual(["homelab-compute/t1", "azael-samsung/t1"]);
  });
});

describe("search", () => {
  it.each([
    ["the login agent on homelab", "homelab-compute/t1"],
    ["fix login", "azael-samsung/t1"],
    ["aegon", "homelab-compute/t7"],
    ["MURMUR", "homelab-compute/t7"],
    ["orchestrator", "azael-samsung/t2"],
    ["release notes", "azael-samsung/t3"],
    ["homelab-compute/t7", "homelab-compute/t7"],
  ])("%s finds %s first", (query, id) => expect(search(all, query)[0].s.id).toBe(id));

  it("gives the same order whichever machine comes first", () => {
    const turned = listSessions([...machines].reverse(), fleet, null);
    for (const q of ["login", "claude", "harns", "release"]) expect(ids(search(turned, q))).toEqual(ids(search(all, q)));
  });

  it("needs every telling word", () => expect(search(all, "login kubernetes")).toEqual([]));
});

describe("which session a call is about", () => {
  it.each(["homelab-compute/t7", "Homelab Compute/T7", "t7"])("%s", (terminal) => expect(resolve(all, { terminal }, null, "act").found.s.id).toBe("homelab-compute/t7"));

  it("a bare address on two machines is asked about, never guessed", () => {
    const e = caught(() => resolve(all, { terminal: "t1" }, null, "open"));
    expect(e.code).toBe("invalid_args");
    expect((e.extra.candidates as any[]).map((c) => c.id)).toEqual(["azael-samsung/t1", "homelab-compute/t1"]);
  });

  it("opens the best match, but won't act on one of two equals", () => {
    const twins = listSessions(machines, by([agent("t1", "Deploy", "idle")], [agent("t2", "Deploy", "working")]), null);
    expect(resolve(twins, { query: "deploy" }, null, "open")).toMatchObject({ found: { s: { id: "homelab-compute/t2" } }, others: [{ s: { id: "azael-samsung/t1" } }] });
    expect(caught(() => resolve(twins, { query: "deploy" }, null, "act")).code).toBe("invalid_args");
  });

  it.each(["open", "act"] as const)("to %s, a plain terminal is found by its address, and by a query only when asked for", (care) => {
    for (const terminal of ["homelab-compute/t9", "Homelab Compute/t9", "t9"]) expect(resolve(all, { terminal }, null, care).found.s.id).toBe("homelab-compute/t9");
    const e = caught(() => resolve(all, { query: "bash" }, null, care));
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("include_shells");
    expect(resolve(all, { query: "bash", include_shells: true }, null, care).found.s.id).toBe("homelab-compute/t9");
  });

  it("falls back to the one open in harns, and says when none is", () => {
    expect(resolve(all, {}, "homelab-compute/t7", "act").found.s.id).toBe("homelab-compute/t7");
    expect(caught(() => resolve(all, {}, null, "act")).code).toBe("invalid_args");
    expect(caught(() => resolve(all, { query: "nothing like it" }, "homelab-compute/t7", "act")).code).toBe("not_found");
    expect(caught(() => resolve(all, { terminal: "t99" }, "homelab-compute/t7", "act")).code).toBe("not_found");
  });
});

describe("new_session", () => {
  it.each([["claude", "claude-code"], ["Claude Code", "claude-code"], ["claude-code", "claude-code"], ["codex", "codex"], ["agy", "antigravity"], ["antigravity", "antigravity"], ["pi", "pi"], ["opencode", "opencode"], ["hermes", "hermes"], ["shell", null], [undefined, null]])("%s starts %s", (said, program) => expect(programFor(said)).toBe(program));

  it.each(["aegon", "fish realtime", "constructor"])("%s is a session's name, not an agent", (said) => {
    const e = caught(() => programFor(said));
    expect(e.code).toBe("invalid_args");
    expect(e.message).toMatch(/focus.*list/);
  });

  it("starts on the machine named, the only one linked, or the one being looked at", () => {
    expect(machineFor(machines, "homelab", null).id).toBe("homelab-compute");
    expect(machineFor([machines[0], { ...machines[1], state: "offline" }], undefined, null).id).toBe("azael-samsung");
    expect(machineFor(machines, undefined, "homelab-compute/t7").id).toBe("homelab-compute");
    expect(caught(() => machineFor(machines, undefined, null))).toMatchObject({ code: "invalid_args", extra: { machines: [{ id: "azael-samsung" }, { id: "homelab-compute" }] } });
    expect(caught(() => machineFor([{ ...machines[0], state: "offline" }], "azael-samsung", null)).code).toBe("offline");
    expect(caught(() => machineFor([], undefined, null)).code).toBe("offline");
  });

  it("a plain terminal gets a name hc takes", () => {
    expect(hcNameFor("Dev server", [])).toBe("dev-server");
    expect(hcNameFor("Dev server", ["dev-server", "dev-server-2"])).toBe("dev-server-3");
    expect(hcNameFor("T7 logs", [])).toBe("term-t7-logs");
    expect(hcNameFor("x".repeat(50), ["x".repeat(28)])).toBe(`${"x".repeat(28)}-2`);
    for (const none of [undefined, "", "\u65e5\u672c"]) expect(hcNameFor(none, [])).toBeUndefined();
  });

  it("a machine is named by id, name or a part only it has", () => {
    expect(machineNamed(machines, "HOMELAB COMPUTE").id).toBe("homelab-compute");
    expect(caught(() => machineNamed(machines, "a")).code).toBe("invalid_args");
    expect(caught(() => machineNamed(machines, "mars")).code).toBe("not_found");
  });

  it("a folder is a path, or the name of one known", () => {
    const known = ["/srv/code/harns", "/srv/code/fish-realtime", "~"];
    expect(folderFor(undefined, known)).toBe("~");
    expect(folderFor("/tmp/x", known)).toBe("/tmp/x");
    expect(folderFor("~/notes", known)).toBe("~/notes");
    expect(folderFor("Fish Realtime", known)).toBe("/srv/code/fish-realtime");
    expect(caught(() => folderFor("mars", known)).code).toBe("invalid_args");
  });
});

describe("arguments and text", () => {
  it("takes only a JSON object with fields of their type", () => {
    const shape = { query: "string", limit: "number", focus: "boolean" } as const;
    expect(parseArgs("", shape)).toEqual({});
    expect(parseArgs('{"query":" ","limit":null,"other":1,"focus":false}', shape)).toEqual({ focus: false });
    for (const bad of ["{", "[]", '"x"', "null", '{"query":1}', '{"limit":"3"}']) expect(caught(() => parseArgs(bad, shape)).code).toBe("invalid_args");
  });

  it("keeps the conversation's newest turns that fit, without tools, and says when it cut", () => {
    const turns = turnsOf([{ kind: "message", role: "user", text: "hi" }, { kind: "tools", calls: [] }, { kind: "message", role: "assistant", text: "hello there" }, { kind: "message", role: "user", text: "go", from: "t2" }]);
    expect(turns).toEqual([{ role: "user", text: "hi" }, { role: "assistant", text: "hello there" }, { role: "agent", text: "go" }]);
    expect(recentTurns(turns, 100)).toEqual({ turns, truncated: false });
    expect(recentTurns(turns, 13)).toEqual({ turns: turns.slice(1), truncated: true });
    expect(recentTurns([{ role: "assistant", text: "0123456789" }], 5)).toEqual({ turns: [{ role: "assistant", text: "…6789" }], truncated: true });
  });

  it("reads a screen without its escapes and boxes", () => {
    expect(screenText("\u001b[1;32mok\u001b[0m  \n\u001b]0;title\u0007\u2502 a \u2502\n\n\n\nb")).toBe("ok\n  a\n\nb");
  });
});
