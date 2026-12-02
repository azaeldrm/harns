import { spawn, type ChildProcess } from "child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { applyRead, blankSession, parseReader } from "@harns/core/model/chat/session.js";
import { HcConnection } from "@harns/core/hc/connection.js";
import { migrate } from "@/storage/db";
import { nodeDriver } from "@/testing/node-sqlite";
import { readerArgv } from "./reading";
import { loadCached, saveRead } from "./transcript-cache";

/**
 * Session-open timing (SPEC targets: a cached open under 300 ms, a first read under 5 s) on a real ~20 MB Claude Code
 * log through hc, as the phone reads it (remote tail, entry cap). Run with HC_TEST_HOST and HARNS_PERF_LOG=<path>;
 * appends the numbers to .local/perf/emulator.md. The phone adds its SSH round trip; device numbers come in Step 18.
 */
const LOG = process.env.HARNS_PERF_LOG;
const maybe = process.env.HC_TEST_HOST && LOG ? describe : describe.skip;
const decode = (b64?: string) => Buffer.from(b64 ?? "", "base64").toString("utf8");

maybe("session open timing", () => {
  let p: ChildProcess;
  let conn: HcConnection;
  beforeAll(async () => {
    p = spawn("hc", ["connect"], { stdio: ["pipe", "pipe", "ignore"] });
    conn = new HcConnection({ write: (b: Uint8Array) => p.stdin!.write(Buffer.from(b)) });
    p.stdout!.on("data", (b: Buffer) => conn.receive(new Uint8Array(b)));
    await conn.hello();
  });
  afterAll(() => p.kill());

  it("first read and cached open of a ~20 MB session", async () => {
    // The Claude reader finds a log through its session record; a closed log gets one in a scratch config folder (the log
    // itself is only linked, never touched).
    const sid = path.basename(LOG!, ".jsonl"), cwd = "/srv/code/perf";
    const conf = mkdtempSync(path.join(os.tmpdir(), "harns-perf-"));
    mkdirSync(path.join(conf, "sessions")); mkdirSync(path.join(conf, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-")), { recursive: true });
    writeFileSync(path.join(conf, "sessions", "perf.json"), JSON.stringify({ pid: 0, sessionId: sid, cwd }));
    symlinkSync(LOG!, path.join(conf, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), `${sid}.jsonl`));
    const t = { machineId: "m1", address: "t0", program: "claude-code", pid: 0, createdMs: 0, cwd, peers: 0 };
    const t0 = performance.now();
    const r = await conn.call("machine.exec", { argv: ["env", `CLAUDE_CONFIG_DIR=${conf}`, ...readerArgv(t, { offset: 0, hint: "perf" })], timeout: 30 }, 35_000).finally(() => rmSync(conf, { recursive: true, force: true }));
    const update = parseReader(decode(r?.stdout));
    const s = blankSession();
    applyRead(s, update);
    const firstRead = performance.now() - t0;
    expect(update?.added?.length ?? 0).toBeGreaterThan(0);

    const db = nodeDriver(); migrate(db);
    saveRead(db, "m1", "k", update);
    const c0 = performance.now();
    const cached = loadCached(db, "m1", "k");
    const s2 = blankSession();
    applyRead(s2, { path: cached!.path, hint: cached!.hint, offset: cached!.offset, leaf: cached!.leaf, reset: true, need: false, meta: cached!.meta, note: "", added: cached!.entries });
    const cachedOpen = performance.now() - c0;

    const out = path.join(__dirname, "../../../.local/perf");
    mkdirSync(out, { recursive: true });
    appendFileSync(path.join(out, "emulator.md"), `\n## Session open, ${(statSync(LOG!).size / 1e6).toFixed(1)} MB Claude Code log (${new Date().toISOString()})\n` +
      `- first read through hc (reader, remote tail, ${update.added.length} entries): ${firstRead.toFixed(0)} ms (target < 5000)\n` +
      `- cached open from SQLite + shaping (${cached!.entries.length} entries): ${cachedOpen.toFixed(0)} ms (target < 300; host CPU, the phone is slower)\n`);
    expect(firstRead).toBeLessThan(5000);
    expect(cachedOpen).toBeLessThan(300);
  }, 60_000);
});
