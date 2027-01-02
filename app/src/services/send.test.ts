import { MessageQueue } from "@harns/core/model/chat/queue.js";
import { memoryBacking } from "@/storage/backing";
import { Kept } from "@/storage/kept";
import { DAEMON_PROGRAM, messageFor, send } from "./send";
import { READER_PROGRAM } from "./reading";
import { fileFor } from "./remote-script";
import { base64ToText, textToBase64 } from "./base64";

describe("send", () => {
  it("names images the harness's way: Claude Code as @mentions, quoted with spaces", () => {
    expect(messageFor("claude-code", ["/x/shot.png", "/x/my shot.png"], "Why is this clipped?")).toBe('@/x/shot.png @"/x/my shot.png" Why is this clipped?');
  });
  it("Pi and OpenCode get the plain path", () => {
    expect(messageFor("pi", ["/x/a.png"], "look")).toBe("/x/a.png look");
    expect(messageFor("opencode", ["/x/a.png"], "look")).toBe("/x/a.png look");
  });
  it("types with terminal.send and no caller", async () => {
    const conn = { call: jest.fn(async () => ({})) };
    expect(await send(conn, { program: "claude-code", terminal: "t7", status: "idle", text: "hi", imagePaths: [] })).toBe("typed");
    expect(conn.call).toHaveBeenCalledWith("terminal.send", { terminal: "t7", text: "hi" }, 45_000);
  });
  it("a blocked agent rejects with code blocked, so the composer keeps the draft (AC 17)", async () => {
    const conn = { call: jest.fn(async () => { throw Object.assign(new Error("blocked"), { kind: "blocked" }); }) };
    await expect(send(conn, { program: "claude-code", terminal: "t7", status: "blocked", text: "hi", imagePaths: [] })).rejects.toMatchObject({ code: "blocked" });
  });
  it("a lost link rejects with send_failed", async () => {
    const conn = { call: jest.fn(async () => { throw Object.assign(new Error("connection lost"), { kind: "lost" }); }) };
    await expect(send(conn, { program: "pi", terminal: "t1", status: "idle", text: "x", imagePaths: [] })).rejects.toMatchObject({ code: "send_failed" });
  });
  it("a send with no answer in time (a slow link) is unconfirmed, not failed: it may have been typed", async () => {
    const conn = { call: jest.fn(async () => { throw Object.assign(new Error("terminal.send timed out"), { kind: "timeout" }); }) };
    await expect(send(conn, { program: "claude-code", terminal: "t7", status: "working", text: "hi", imagePaths: [] })).rejects.toMatchObject({ code: "unconfirmed" });
  });
  it("a Codex message the daemon doesn't answer in time is unconfirmed too, and isn't typed as well", async () => {
    const conn = { call: jest.fn(async (..._args: unknown[]) => { throw Object.assign(new Error("terminal.run timed out"), { kind: "timeout" }); }) };
    await expect(send(conn, { program: "codex", terminal: "t2", status: "idle", text: "fix the build", imagePaths: [], sessionPath: "/r/rollout-2026-01-01T00-00-00-0198a6c2-1111-2222-3333-444455556666.jsonl" }))
      .rejects.toMatchObject({ code: "unconfirmed" });
    expect(conn.call.mock.calls.map((c: unknown[]) => c[0])).not.toContain("terminal.send");
  });
  it("a Codex message through the daemon installs and runs DAEMON_PROGRAM, not READER_PROGRAM", async () => {
    const daemonFile = fileFor("daemon", DAEMON_PROGRAM);
    const readerFile = fileFor("reader", READER_PROGRAM);
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    let installed = false;
    const conn = {
      call: jest.fn(async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        const argv = (params.argv as string[] | undefined) ?? [];
        if (method === "machine.exec" && argv[2]?.includes("cat >")) {
          installed = true;
          return { code: 0, stdout: "", stderr: "" };
        }
        if (method === "machine.exec" && !installed) return { code: 97, stdout: "", stderr: "" };
        return { code: 0, stdout: textToBase64(`DAEMON|${encodeURIComponent(JSON.stringify({ sent: true }))}\n`), stderr: "" };
      }),
    };
    const result = await send(conn, { program: "codex", terminal: "t2", status: "idle", text: "fix the build", imagePaths: ["/srv/work/ripple/shot.png"], sessionPath: "/r/rollout-2026-01-01T00-00-00-0198a6c2-1111-2222-3333-444455556666.jsonl" });
    expect(result).toBe("daemon");
    expect(DAEMON_PROGRAM).not.toBe(READER_PROGRAM);
    const runArgv = calls.map((c) => (c.params.argv as string[] | undefined) ?? []).join(" ");
    expect(runArgv).toContain(daemonFile);
    expect(runArgv).not.toContain(readerFile);
    const installCall = calls.find((c) => ((c.params.argv as string[] | undefined)?.[2] ?? "").includes("cat >"));
    expect(installCall).toBeTruthy();
    expect(base64ToText(String(installCall!.params.input))).toBe(DAEMON_PROGRAM);
    const execCall = calls.at(-1)!;
    const argv = (execCall.params.argv as string[]) ?? [];
    const daemonAt = argv.indexOf("--daemon");
    expect(argv[argv.indexOf("--app") + 1]).toBe("codex");
    expect(JSON.parse(argv[daemonAt + 1])).toEqual({
      op: "send",
      thread: "0198a6c2-1111-2222-3333-444455556666",
      text: "fix the build",
      images: ["/srv/work/ripple/shot.png"],
    });
  });
  it("Codex commands and prompt answers stay typed, never through the daemon", async () => {
    const conn = { call: jest.fn(async (..._args: unknown[]) => ({})) };
    await send(conn, { program: "codex", terminal: "t2", status: "idle", text: "/compact", imagePaths: [], sessionPath: "/r/rollout-2026-01-01T00-00-00-0198a6c2-1111-2222-3333-444455556666.jsonl" });
    expect(conn.call.mock.calls.map((c: unknown[]) => c[0])).toEqual(["terminal.send"]);
  });
});

describe("queue (core's MessageQueue on the app's Kept)", () => {
  it("drains one message per turn when idle or done, never while blocked", () => {
    const q = new MessageQueue(new Kept("queue", 200, memoryBacking()));
    q.add("s", { text: "one" }); q.add("s", { text: "two" });
    expect(q.take("s", "blocked", 0)).toBeNull();
    expect(q.take("s", "idle", 0)?.text).toBe("one");
    expect(q.take("s", "idle", 1000)).toBeNull(); // waits for the turn that message started
    expect(q.take("s", "working", 2000)).toBeNull();
    expect(q.take("s", "done", 3000)?.text).toBe("two");
  });
});

describe("skills that need a second Enter", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it("Codex: a $skill left open in its list gets Enter again, after the first one chose it", async () => {
    const conn = { call: jest.fn(async (..._args: unknown[]) => ({})) };
    const sent = send(conn, { program: "codex", terminal: "t2", status: "idle", text: "$imagegen", imagePaths: [] });
    await jest.advanceTimersByTimeAsync(400);
    await sent;
    expect(conn.call.mock.calls.map((c: unknown[]) => c[0])).toEqual(["terminal.send", "terminal.keys"]);
    expect(conn.call).toHaveBeenLastCalledWith("terminal.keys", { terminal: "t2", keys: ["enter"] });
  });
  it("words after it closed the list: one Enter", async () => {
    const conn = { call: jest.fn(async (..._args: unknown[]) => ({})) };
    await send(conn, { program: "codex", terminal: "t2", status: "idle", text: "$imagegen a cat", imagePaths: [] });
    expect(conn.call.mock.calls.map((c: unknown[]) => c[0])).toEqual(["terminal.send"]);
  });
  it("Claude Code's /skill needs only one", async () => {
    const conn = { call: jest.fn(async (..._args: unknown[]) => ({})) };
    await send(conn, { program: "claude-code", terminal: "t7", status: "idle", text: "/simplify", imagePaths: [] });
    expect(conn.call.mock.calls.map((c: unknown[]) => c[0])).toEqual(["terminal.send"]);
  });
});
