import { AppState } from "react-native";
import { router } from "expo-router";
import { HarnsBridge, type BridgeCall } from "harns-bridge";
import { settingsDamaged } from "@/storage/mmkv";
import { useMachines, useTerminals } from "@/stores";
import { LINGER_MS, LINKS_WAIT_MS, STALE_MS, handle, startBridge } from "./bridge";
import { links } from "./links";
import { queue } from "./queue";
import { viewing } from "./viewing";

jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock("@/storage/db", () => ({ database: () => { throw new Error("no database here"); } }));
jest.mock("@/storage/mmkv", () => ({ mmkvBacking: jest.requireActual("@/storage/backing").memoryBacking, settingsDamaged: jest.fn(() => false) }));
jest.mock("./links", () => ({ links: { service: jest.fn(), wake: jest.fn(), rest: jest.fn() } }));

const call = jest.fn();
const asked = (method: string) => call.mock.calls.filter(([m]) => m === method).map(([, p]) => p);
const b64 = (s: string) => Buffer.from(s).toString("base64");
const term = (address: string, title: string, state: string, more: object = {}) => ({ address, title, created_ms: 5, state: "live", pid: 1, cwd: "/srv/work/harns", status: { app: "claude-code", state }, ...more });
const run = (method: string, args: object = {}, ms = 15_000) => handle(method, JSON.stringify(args), ms) as Promise<any>;
const machine = (id: string) => ({ id, name: id, user: "u", hostKey: { alg: "", key: "", sha256: "" }, hcPath: "hc", addedMs: 0 });

beforeEach(() => {
  jest.clearAllMocks();
  viewing.set(null);
  AppState.currentState = "background";
  useMachines.setState({ machines: [machine("laptop"), machine("hilltop")], states: { laptop: { state: "connected" }, hilltop: { state: "connected" } } });
  useTerminals.setState({ logged: {}, byMachine: {
    laptop: { seq: 1, terminals: { t1: term("t1", "Fix login", "idle"), t2: term("t2", "Shell", "", { status: undefined, foreground: { name: "bash" } }) } },
    hilltop: { seq: 1, terminals: { t1: term("t1", "Deploy", "working"), t5: term("t5", "", "blocked", { parent: "t1", name: "migration" }) } },
  } });
  (links.service as jest.Mock).mockReturnValue({ conn: { call } });
  call.mockImplementation(async (method: string, p: any) => {
    if (method === "terminal.run") return { address: "t20" };
    if (method === "terminal.get") return p.terminal === "t20" ? term("t20", "", "idle") : null;
    if (method === "machine.exec") return { code: 0, stdout: b64("claude\ncodex\n"), stderr: "" };
    if (method === "terminal.read") return { text: "\u001b[1mready\u001b[0m\n$ " };
    return {};
  });
});

describe("the bridge's methods", () => {
  it("ping and status cover every machine", async () => {
    expect(await run("ping")).toMatchObject({ ok: true, result: { version: 1.2, machines: [{ id: "laptop", state: "connected" }, { id: "hilltop" }] } });
    viewing.set("laptop/t1");
    expect((await run("status")).result).toMatchObject({ activeSession: { id: "laptop/t1" }, counts: { total: 3, primary: 2, subAgents: 1, working: 1, blocked: 1, idle: 1, shells: 1 }, workingOrBlocked: [{ id: "hilltop/t5" }, { id: "hilltop/t1" }] });
  });

  it("list limits what it returns and says how many there are", async () => {
    expect((await run("list", { include_sub_agents: true, limit: 2 })).result).toMatchObject({ total: 3, sessions: [{ id: "hilltop/t5" }, { id: "hilltop/t1" }] });
    expect((await run("list", { machine: "laptop" })).result.sessions).toHaveLength(1);
    expect((await run("list", { machine: "laptop", include_shells: true })).result.sessions).toMatchObject([{ status: "idle" }, { id: "laptop/t2", title: "bash", status: "shell", app: "bash" }]);
    expect(await run("list", { status_filter: "running" })).toMatchObject({ ok: false, code: "invalid_args" });
    expect(await run("list", { machine: "mars" })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("list gives what runs under a session, found as focus finds it", async () => {
    const terms = useTerminals.getState().byMachine.hilltop.terminals as any;
    terms.t6 = { address: "t6", created_ms: 5, state: "live", status: null, name: "gallery-serve", argv: ["sh"], parent: "t5" };
    terms.t8 = term("t8", "Deep", "working", { parent: "t6" });
    for (const parent of ["hilltop/t1", "Hilltop/T1", "deploy"]) {
      expect((await run("list", { parent })).result).toMatchObject({ total: 2, parent: { id: "hilltop/t1" }, sessions: [{ id: "hilltop/t5" }, { id: "hilltop/t8" }] });
      expect((await run("list", { parent, include_shells: true })).result).toMatchObject({ total: 3, sessions: [{ id: "hilltop/t5" }, { id: "hilltop/t8" }, { id: "hilltop/t6" }] });
    }
    expect((await run("list", { parent: "deploy", status_filter: "blocked" })).result.total).toBe(1);
    expect((await run("list", { parent: "deploy", query: "deep" })).result.sessions).toMatchObject([{ id: "hilltop/t8" }]);
    expect((await run("list", { parent: "hilltop/t8" })).result).toMatchObject({ total: 0, sessions: [] });
    expect(await run("list", { parent: "t1" })).toMatchObject({ code: "invalid_args", candidates: [{ id: "laptop/t1" }, { id: "hilltop/t1" }] });
    for (const parent of ["t99", "nothing like it", "gallery"]) expect(await run("list", { parent })).toMatchObject({ code: "not_found" });
    expect((await run("list", { parent: "gallery", include_shells: true })).result).toMatchObject({ parent: { id: "hilltop/t6" }, sessions: [{ id: "hilltop/t8" }] });
  });

  it("focus finds a sub-agent on any machine, and navigates only when harns is in front", async () => {
    expect((await run("focus", { query: "migration" })).result).toMatchObject({ deepLink: "harns://agent/hilltop/t5", navigated: false });
    expect(router.push).not.toHaveBeenCalled();
    AppState.currentState = "active";
    expect((await run("focus", { query: "migration" })).result.navigated).toBe(true);
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "hilltop", address: "t5" } });
  });

  it("a query reaches a plain terminal only with include_shells, whatever is done to it; its address always does", async () => {
    for (const m of ["focus", "read", "send", "interrupt", "close_session"]) {
      const more = m === "send" ? { message: "ls" } : {};
      expect(await run(m, { query: "shell", ...more }, 35_000)).toMatchObject({ ok: false, code: "not_found" });
      expect(await run(m, { query: "shell", include_shells: true, ...more }, 35_000)).toMatchObject({ ok: true, result: { session: { id: "laptop/t2", status: "shell" } } });
      expect(await run(m, { terminal: "laptop/t2", ...more }, 35_000)).toMatchObject({ ok: true, result: { session: { id: "laptop/t2" } } });
    }
  });

  it("read gives a plain terminal's screen as text", async () => {
    expect((await run("read", { terminal: "laptop/t2" })).result).toMatchObject({ source: "terminal", text: "ready\n$", truncated: false, session: { id: "laptop/t2" } });
  });

  it("send types the message into the session, on its machine", async () => {
    expect(await run("send", { terminal: "hilltop/t1", message: "go on" }, 35_000)).toMatchObject({ ok: true, result: { queued: false, session: { id: "hilltop/t1" } } });
    expect(links.service).toHaveBeenLastCalledWith("hilltop");
    expect(asked("terminal.send")).toEqual([{ terminal: "t1", text: "go on" }]);
    expect(await run("send", { terminal: "hilltop/t1" })).toMatchObject({ code: "invalid_args" });
  });

  it("send holds a message for a session whose machine dropped, and says so", async () => {
    useMachines.getState().setState("hilltop", "offline");
    expect(await run("send", { terminal: "hilltop/t1", message: "later" }, 35_000)).toMatchObject({ ok: true, result: { queued: true } });
    expect(asked("terminal.send")).toEqual([]);
    expect(queue.list("hilltop/t1@5")).toEqual([{ text: "later", imagePaths: [], program: "claude-code" }]);
  });

  it("send to an agent waiting on a question says so", async () => {
    call.mockRejectedValue(Object.assign(new Error("blocked"), { kind: "blocked" }));
    expect(await run("send", { terminal: "hilltop/t5", message: "yes" }, 35_000)).toMatchObject({ ok: false, code: "error", reason: "blocked" });
  });

  it("a send nobody confirmed may have arrived", async () => {
    call.mockRejectedValue(Object.assign(new Error("timed out"), { kind: "timeout" }));
    expect(await run("send", { terminal: "hilltop/t1", message: "x" }, 35_000)).toMatchObject({ ok: false, code: "timeout", maybeDone: true });
  });

  it("interrupt and close need the machine", async () => {
    expect(await run("interrupt", { query: "deploy" }, 35_000)).toMatchObject({ ok: true });
    expect(asked("terminal.interrupt")).toEqual([{ terminal: "t1" }]);
    useMachines.getState().setState("hilltop", "offline");
    for (const m of ["interrupt", "close_session"]) expect(await run(m, { terminal: "hilltop/t1" }, 35_000)).toMatchObject({ ok: false, code: "offline" });
  });

  it("close ends the session and what it started, and never guesses which", async () => {
    viewing.set("hilltop/t1");
    expect(await run("close_session", {}, 35_000)).toMatchObject({ code: "invalid_args" });
    expect(asked("terminal.kill")).toEqual([]);
    expect(await run("close_session", { terminal: "hilltop/t1" }, 35_000)).toMatchObject({ ok: true, result: { closedSubAgents: 1 } });
    expect(asked("terminal.kill")).toEqual([{ terminal: "t5" }, { terminal: "t1" }]);
  });

  it("close counts the agents and the plain terminals it ended apart", async () => {
    useTerminals.getState().byMachine.hilltop.terminals.t6 = { address: "t6", created_ms: 5, state: "live", status: null, name: "gallery-serve", argv: ["sh"], parent: "t5" } as any;
    expect(await run("close_session", { terminal: "hilltop/t1" }, 35_000)).toMatchObject({ ok: true, result: { closedSubAgents: 1, closedShells: 1, session: { subAgents: 1, shells: 1, childShells: [{ address: "t6", name: "gallery-serve", app: "sh" }] } } });
  });

  it("new_session names a plain terminal in hc, where its name comes from", async () => {
    call.mockImplementation(async (method: string, p: any) => (method === "terminal.run" ? { address: "t20" } : method === "terminal.get" ? { address: "t20", created_ms: 5, state: "live", status: null, name: asked("terminal.run")[0].name, argv: ["bash"], foreground: { name: "bash" } } : p && {}));
    expect(await run("new_session", { agent: "shell", machine: "hilltop", name: "Dev server" }, 35_000)).toMatchObject({ ok: true, result: { session: { title: "dev-server", name: "dev-server", app: "bash", status: "shell" } } });
    expect(asked("terminal.run")[0]).toMatchObject({ name: "dev-server" });
  });

  it("close says so when the session is still there", async () => {
    call.mockImplementation(async (method: string) => { if (method === "terminal.get") return { state: "live" }; if (method === "terminal.kill") throw new Error("no"); return {}; });
    expect(await run("close_session", { terminal: "laptop/t1" }, 35_000)).toMatchObject({ ok: false, code: "error" });
  }, 15_000);

  it("new_session starts the agent where asked, named, with its task", async () => {
    const r = await run("new_session", { agent: "claude", machine: "hilltop", folder: "harns", name: "Docs", task: "write them" }, 35_000);
    expect(r).toMatchObject({ ok: true, result: { deepLink: "harns://agent/hilltop/t20", session: { id: "hilltop/t20", title: "Docs", app: "claude-code", status: "working" } } });
    expect(asked("terminal.run")[0]).toMatchObject({ cwd: "/srv/work/harns", line: expect.stringContaining("write them") });
    expect(asked("terminal.label")).toEqual([{ terminal: "t20", labels: { "harns.title": "Docs" } }]);
  });

  it("new_session starts nothing for a project's name, a program that isn't there, a machine left open or a task without an agent", async () => {
    for (const args of [{ agent: "orbit", machine: "hilltop" }, { agent: "pi", machine: "hilltop" }, { agent: "claude" }, { machine: "hilltop", task: "rm it" }]) {
      expect(await run("new_session", args, 35_000)).toMatchObject({ ok: false, code: "invalid_args" });
    }
    expect(asked("terminal.run")).toEqual([]);
  });

  it("nothing is answered from empty settings while the saved ones are damaged", async () => {
    jest.mocked(settingsDamaged).mockReturnValue(true);
    try {
      expect(await handle("ping", "{}", 15_000)).toMatchObject({ ok: false, code: "error", error: expect.stringContaining("open harns") });
      expect(links.wake).not.toHaveBeenCalled();
    } finally { jest.mocked(settingsDamaged).mockReturnValue(false); }
  });
  it("a failure is an envelope whatever fails", async () => {
    expect(await handle("toString", "{}", 15_000)).toMatchObject({ ok: false, code: "invalid_args" });
    expect(await handle("list", "{", 15_000)).toMatchObject({ ok: false, code: "invalid_args" });
    expect(await run("read", { terminal: "t99" })).toMatchObject({ ok: false, code: "not_found" });
    useMachines.getState().setState("hilltop", "offline");
    expect(await run("read", { query: "nothing like it" })).toMatchObject({ code: "not_found", notConnected: [{ id: "hilltop" }] });
    useMachines.getState().setState("laptop", "offline");
    expect(await run("read", { query: "nothing like it" })).toMatchObject({ code: "offline" });
  });
});

describe("time", () => {
  it("does nothing once the caller is about to be told it failed", async () => {
    expect(await run("send", { terminal: "hilltop/t1", message: "late" }, 1500)).toMatchObject({ ok: false, code: "timeout", error: expect.stringContaining("nothing was done") });
    expect(asked("terminal.send")).toEqual([]);
  });

  it("answers before the time is up when the machine doesn't", async () => {
    call.mockReturnValue(new Promise(() => {}));
    const before = Date.now();
    expect(await run("interrupt", { terminal: "hilltop/t1" }, 2500)).toMatchObject({ ok: false, code: "timeout", maybeDone: true });
    expect(Date.now() - before).toBeLessThan(2500);
  });
});

describe("calls from the native side", () => {
  let native: (c: BridgeCall) => void;
  const answer = (id: string) => { const hit = (HarnsBridge.respond as jest.Mock).mock.calls.find(([x]) => x === id); return hit && JSON.parse(hit[1]); };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("holds JS awake, waits for the links a cold start opens, and answers by id", async () => {
    startBridge();
    expect(HarnsBridge.listen).toHaveBeenCalled();
    native = (HarnsBridge.addListener as jest.Mock).mock.calls[0][1];
    useMachines.setState({ states: { laptop: { state: "connecting" }, hilltop: { state: "connecting" } } });
    native({ id: "c1", method: "list", args: "{}", timeoutMs: 15_000 });
    expect(HarnsBridge.hold).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(500);
    useMachines.getState().setState("laptop", "connected");
    useMachines.getState().setState("hilltop", "connecting", "retrying in 5s (network)");
    (links.service as jest.Mock).mockReturnValue({ conn: { call }, failures: 1 });
    await jest.advanceTimersByTimeAsync(1000);
    expect(answer("c1")).toBeUndefined(); // one failed try isn't offline: the next often gets through
    (links.service as jest.Mock).mockReturnValue({ conn: { call }, failures: 3 });
    await jest.advanceTimersByTimeAsync(100);
    expect(answer("c1")).toMatchObject({ ok: true, result: { total: 2, machines: [{ id: "laptop", state: "connected" }, { id: "hilltop", detail: expect.stringContaining("retrying") }] } });

    // another call soon after keeps the same hold; once they stop, the links close with it
    await jest.advanceTimersByTimeAsync(LINGER_MS - 1000);
    native({ id: "c2", method: "ping", args: "{}", timeoutMs: 15_000 });
    await jest.advanceTimersByTimeAsync(LINGER_MS - 1000);
    expect(HarnsBridge.hold).toHaveBeenCalledTimes(1);
    expect(links.rest).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(2000);
    expect(links.rest).toHaveBeenCalledTimes(1);
  });

  it("answers with what it has when a machine never says", async () => {
    useMachines.setState({ states: { laptop: { state: "connecting" }, hilltop: { state: "connecting" } } });
    native({ id: "c3", method: "status", args: "{}", timeoutMs: 15_000 });
    await jest.advanceTimersByTimeAsync(LINKS_WAIT_MS - 500);
    expect(answer("c3")).toBeUndefined();
    await jest.advanceTimersByTimeAsync(600);
    expect(answer("c3")).toMatchObject({ ok: true, result: { machines: [{ state: "connecting" }, { state: "connecting" }] } });
    await jest.advanceTimersByTimeAsync(LINGER_MS);
  });

  it("starts links over when Android may have frozen harns since it was last used", async () => {
    await jest.advanceTimersByTimeAsync(STALE_MS + LINGER_MS);
    native({ id: "c4", method: "ping", args: "{}", timeoutMs: 15_000 });
    expect(links.wake).toHaveBeenLastCalledWith(true);
    await jest.advanceTimersByTimeAsync(LINGER_MS);

    call.mockReturnValue(new Promise(() => {}));
    native({ id: "slow", method: "interrupt", args: '{"terminal":"hilltop/t1"}', timeoutMs: 35_000 });
    await jest.advanceTimersByTimeAsync(STALE_MS * 2);
    native({ id: "beside", method: "ping", args: "{}", timeoutMs: 15_000 });
    expect(links.wake).toHaveBeenLastCalledWith(false); // not under a call still going
    await jest.advanceTimersByTimeAsync(35_000 + LINGER_MS);

    AppState.currentState = "active";
    await jest.advanceTimersByTimeAsync(STALE_MS * 2);
    native({ id: "c5", method: "ping", args: "{}", timeoutMs: 15_000 });
    expect(links.wake).toHaveBeenLastCalledWith(false);
    await jest.advanceTimersByTimeAsync(LINGER_MS);
  });
});
