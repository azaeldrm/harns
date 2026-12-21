import { keepListing, openKey } from "@harns/core/model/sidebar/past-sessions.js";
import { migrate } from "@/storage/db";
import { memoryBacking } from "@/storage/backing";
import { nodeDriver } from "@/testing/node-sqlite";
import { sessionKey as liveKey } from "./session-key";
import { PastStore, knownPaths, mergeMachine, openKeys, pastNames, pastView, runningLogs, resumeArgv, sessionKey, sidebarTerms, updateLinks, type KeptPast } from "./past-sessions";

const H = 3_600_000;
const items = [
  { a: "claude", id: "c1", title: "Explore-effort 0.9.0", cwd: "/srv/code/murmur", start: 10 * H, at: 15 * H, path: "/home/a/.claude/projects/m/c1.jsonl" },
  { a: "codex", id: "x1", title: "Benchmarks for Maya", cwd: "/srv/homelab/docker", start: 1 * H, at: 2 * H, path: "/home/a/.codex/sessions/x1.jsonl" },
  { a: "pi", id: "p1", title: "diarization spike", cwd: "/srv/code/murmur", start: 3 * H, at: 4 * H, path: "/home/a/.pi/sessions/p1.jsonl" },
];
const store = () => { const db = nodeDriver(); migrate(db); return new PastStore(db, memoryBacking(), () => ({ m1: "homelab-compute" })); };

describe("past sessions", () => {
  it("keeps a machine's list in SQLite and loads it back the same", () => {
    const s = store();
    const kept = keepListing({}, "m1", items, 20 * H) as KeptPast;
    s.save(kept, "m1");
    expect(s.load()).toEqual(kept);
  });

  it("searches offline: 'murmur' finds the sessions in that folder, by word prefix too (AC 25)", () => {
    const s = store();
    s.save(keepListing({}, "m1", items, 20 * H) as KeptPast, "m1");
    expect(s.search("murmur")).toEqual(new Set([sessionKey("m1", items[0]), sessionKey("m1", items[2])]));
    expect(s.search("bench")).toEqual(new Set([sessionKey("m1", items[1])]));
    expect(s.search("homelab-compute codex")).toEqual(new Set([sessionKey("m1", items[1])])); // machine and harness names too
    expect(s.search("  ")).toBeNull();
  });

  it("names a session by the terminal it ran in, and finds it by that name or its first prompt", () => {
    const s = store();
    const prompted = { a: "agy", id: "g1", title: "", prompt: "Read and follow /srv/b/jim-cramer.md", cwd: "/srv/code/murmur", start: 12 * H, at: 13 * H, path: "/l/g1.jsonl" };
    const kept = keepListing({}, "m1", [...items, prompted], 20 * H) as KeptPast;
    s.save(kept, "m1");
    expect(s.load()).toEqual(kept);
    const terms = sidebarTerms({ m1: { terminals: { t1: { address: "t1", created_ms: 10 * H, cwd: "/srv/code/murmur", state: "live", name: "w-chat-font", foreground: { argv: ["claude"] } } } } });
    const links = updateLinks({}, terms, kept, {}, 20 * H);
    const rows = pastView(kept, new Set(["m1"]), new Set(), links, [], null) as any[];
    expect(rows.map((r) => r.s.title)).toEqual(["w-chat-font", "jim-cramer", "diarization spike", "Benchmarks for Maya"]);
    const names = pastNames(kept, links);
    const found = (q: string) => (pastView(kept, new Set(["m1"]), new Set(), links, [], s.search(q, names)) as any[]).map((r) => r.s.id);
    expect(found("chat-font homelab")).toEqual(["c1"]);
    expect(found("explore")).toEqual(["c1"]);
    expect(found("follow cramer")).toEqual(["g1"]);
  });

  it("an offline machine's sessions still list and match, marked offline", () => {
    const s = store();
    const kept = keepListing({}, "m1", items, 20 * H) as KeptPast;
    s.save(kept, "m1");
    const rows = pastView(s.load(), new Set(), new Set(), {}, [], s.search("murmur"));
    expect(rows.map((r: any) => r.s.id)).toEqual(["c1", "p1"]);
    expect(rows.every((r: any) => r.s.offline)).toBe(true);
  });

  it("a later read that gives an old log as {path, at} keeps what was kept for it, with its new time", () => {
    const kept = keepListing({}, "m1", items, 20 * H) as KeptPast;
    const next = keepListing(kept, "m1", [{ path: items[1].path, at: 30 * H }], 31 * H) as KeptPast;
    expect(next.m1.items.find((s) => s.id === "x1")).toMatchObject({ title: "Benchmarks for Maya", at: 30 * H });
  });

  it("a delta upsert in PastStore adds, updates and removes rows in SQLite and FTS", () => {
    const s = store();
    const first = keepListing({}, "m1", items, 20 * H) as KeptPast;
    s.save(first, "m1");
    const updated = keepListing(first, "m1", [
      { ...items[0], title: "Renamed effort", at: 25 * H },
      { a: "agy", id: "a1", title: "Global AGENTS check", prompt: "Check CLAUDE.md", cwd: "/srv/code", start: 24 * H, at: 26 * H, path: "/l/a1.jsonl" },
    ], 27 * H) as KeptPast;
    s.save(updated, "m1");
    expect(s.load()).toEqual(updated);
    expect(s.search("renamed")).toEqual(new Set([sessionKey("m1", items[0])]));
    expect(s.search("explore")).toEqual(new Set());
    expect(s.search("agents claude")).toEqual(new Set([sessionKey("m1", { a: "agy", id: "a1" })]));
    const pruned = keepListing(updated, "m1", [items[1]], 50 * H, true) as KeptPast;
    s.save(pruned, "m1");
    expect(s.load()).toEqual(pruned);
    expect(s.search("agents")).toEqual(new Set());
    expect(s.search("maya")).toEqual(new Set([sessionKey("m1", items[1])]));
  });

  it("sub-agents fold under the session that started them", () => {
    const kept = keepListing({}, "m1", items, 20 * H) as KeptPast;
    const terms = sidebarTerms({ m1: { terminals: {
      t1: { address: "t1", created_ms: 10 * H, cwd: "/srv/code/murmur", state: "live" },
      t2: { address: "t2", parent: "t1", created_ms: 3 * H, cwd: "/srv/code/murmur", state: "live" },
    } } });
    const links = updateLinks({}, terms, kept, { [`m1/t1@${10 * H}`]: { path: items[0].path }, [`m1/t2@${3 * H}`]: { path: items[2].path } }, 20 * H);
    const finished = terms.map((t) => ({ ...t, state: "finished" }));
    const rows = pastView(kept, new Set(["m1"]), new Set(), links, finished, null);
    const group = rows.find((r: any) => r.kind === "group") as any;
    expect(group.head.id).toBe("c1");
    expect(group.kids.map((k: any) => k.id)).toEqual(["p1"]);
  });

  it("resumes each harness its own way (AC 26)", () => {
    expect(resumeArgv(items[0], [])).toEqual(["claude", "--resume", "c1"]);
    expect(resumeArgv(items[1], [])).toEqual(["codex", "resume", "x1"]);
    expect(resumeArgv(items[2], [])).toEqual(["pi", "--session", items[2].path]);
    expect(resumeArgv({ a: "opencode", id: "o1", path: "/x" }, [])).toEqual(["opencode", "--session", "o1"]);
  });
});

describe("review fixes", () => {
  it("live chat views key the same session Past and sub-agent matching expect (R2)", () => {
    const byMachine = { m1: { terminals: { t1: { address: "t1", created_ms: 10 * H }, t2: { address: "t2", parent: "t1", created_ms: 3 * H } } } };
    const views = { [liveKey("m1", "t1", 10 * H)]: { path: items[0].path }, [liveKey("m1", "t2", 3 * H)]: { path: items[2].path } };
    expect(knownPaths(views, byMachine)).toEqual({ [`m1/t1@${10 * H}`]: { path: items[0].path }, [`m1/t2@${3 * H}`]: { path: items[2].path } });
    // the running session is left out of Past
    const open = openKeys(Object.fromEntries(Object.entries(views).map(([k, v]: any) => [k, v.path])));
    expect(open.has(openKey("m1", items[0].path))).toBe(true);
    const kept = keepListing({}, "m1", items, 20 * H) as KeptPast;
    const rows = pastView(kept, new Set(["m1"]), open, {}, sidebarTerms(byMachine), null);
    expect(rows.flatMap((r: any) => (r.kind === "group" ? [r.head, ...r.kids] : [r.s])).map((s: any) => s.id)).toEqual(["x1"]);
  });

  it("a stale view (a terminal re-created at the same address) doesn't match", () => {
    expect(knownPaths({ [liveKey("m1", "t1", 5)]: { path: "/p" } }, { m1: { terminals: { t1: { address: "t1", created_ms: 6 } } } })).toEqual({});
  });

  it("two machines read at once both keep their sessions (R7)", () => {
    const before = {} as KeptPast;
    const a = keepListing(before, "m1", items.slice(0, 1), 20 * H) as KeptPast; // both reads started from `before`
    const b = keepListing(before, "m2", items.slice(1, 2), 20 * H) as KeptPast;
    const kept = mergeMachine(mergeMachine(before, a, "m1"), b, "m2");
    expect(Object.keys(kept).sort()).toEqual(["m1", "m2"]);
  });
});

describe("running agents are left out of Past (found on the S24)", () => {
  const kept = keepListing({}, "m1", [
    { a: "claude", id: "e1", title: "Android Emulators", cwd: "/srv/homelab/docker", start: 2 * H, at: 9 * H, path: "/l/e1.jsonl" },
    { a: "claude", id: "e0", title: "Android Emulators", cwd: "/srv/homelab/docker", start: 1 * H, at: 1.5 * H, path: "/l/e0.jsonl" },
    { a: "claude", id: "s1", title: "Spec review", cwd: "/srv/code/murmur", start: 5 * H, at: 5.5 * H, path: "/l/s1.jsonl" },
    { a: "codex", id: "x1", title: "Benchmarks", cwd: "/srv/bench", start: 3 * H + 30_000, at: 4 * H, path: "/l/x1.jsonl" },
  ], 10 * H) as KeptPast;
  const term = (address: string, created: number, cwd: string, title: string, argv: string[]) =>
    ({ address, created_ms: created, cwd, title, state: "live", foreground: { argv, cwd } });

  it("a running agent claims its log by start time, or by its title in its folder, without opening its chat", () => {
    const byMachine = { m1: { terminals: {
      t1: term("t1", 3 * H, "/srv/bench", "Benchmarks", ["codex"]),          // started 30 s after the terminal
      t2: term("t2", 1.8 * H, "/srv/homelab/docker", "Android Emulators", ["claude"]), // first prompt long after
    } } };
    const live = runningLogs(kept, byMachine, {});
    expect(live).toEqual(new Set([openKey("m1", "/l/x1.jsonl"), openKey("m1", "/l/e1.jsonl")]));
    const rows = pastView(kept, new Set(["m1"]), live, {}, sidebarTerms(byMachine), null);
    expect(rows.map((r: any) => r.s.id).sort()).toEqual(["e0", "s1"]); // the older same-titled session stays
  });

  it("an opened chat's exact log wins even outside the start-time window, and plain shells claim nothing", () => {
    const byMachine = { m1: { terminals: {
      t3: term("t3", 9 * H, "/srv/code/murmur", "Unrelated title", ["claude"]),
      t4: term("t4", 3 * H, "/srv/bench", "bash", ["bash"]),
    } } };
    const live = runningLogs(kept, byMachine, { [liveKey("m1", "t3", 9 * H)]: { path: "/l/s1.jsonl" } });
    expect(live).toEqual(new Set([openKey("m1", "/l/s1.jsonl")]));
  });
});
