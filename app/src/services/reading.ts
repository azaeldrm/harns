import { READER_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { PROGRAMS } from "@harns/core/model/agents.js";
import { applyRead, blankSession, compressedReader, parseReader, readerArgs, readerProgram } from "@harns/core/model/chat/session.js";
import type { Driver } from "@/storage/db";
import { loadCached, saveRead } from "./transcript-cache";
import { sessionKey } from "./session-key";
import { execKept } from "./remote-script";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";
import { background } from "@/services/background";

export type ReadTarget = { machineId: string; address: string; program: string; pid: number; createdMs: number; cwd: string; peers: number; recorded?: string[] };

/** Programs whose sessions harns reads (the readers in core/readers); the rest show their terminal only. */
export const READ = new Set(Object.keys(PROGRAMS));
/** How often the session on screen is read again (agent-chat's cadence). */
export const ON_SCREEN_MS = 1500;
/** When the reader can't tell this terminal's session from others of its program without the screen (NEED|screen), how
 * often the screen is sent to it: a few seconds, so a fresh conversation shows soon after its first message. */
export const SCREEN_EVERY_MS = 3000;

export { sessionKey, parseSessionKey } from "./session-key";

/** The `python3 -c` command that runs the bundled reader once for `t`, from where its session was last read. */
export function readerArgv(t: ReadTarget, at: { offset: number; path?: string; hint?: string; leaf?: string }): string[] {
  return ["python3", "-c", READER_PROGRAM, ...readerArgsFor(t, at)];
}

/** The reader as a program (kept on the machine by execKept, so a read sends only its arguments). */
export const READER_PROGRAM = readerProgram(compressedReader(READER_ZLIB_B64));

/** The reader's arguments for `t`, from where its session was last read. */
export function readerArgsFor(t: ReadTarget, at: { offset: number; path?: string; hint?: string; leaf?: string; screen?: string; brief?: boolean }): string[] {
  const term = { harness: { reader: t.program }, label: PROGRAMS[t.program as keyof typeof PROGRAMS]?.name ?? t.program, pid: t.pid, created: t.createdMs, cwd: t.cwd, recorded: t.recorded, remote: true };
  return readerArgs(term, { ...at, peers: t.peers });
}

/**
 * One open session: shows the cached transcript at once, then reads from its machine with the bundled reader —
 * every ON_SCREEN_MS while on screen, and at once when hc reports a change in that terminal.
 */
export class SessionReader {
  readonly key: string;
  private readonly cacheKey: string;
  private session = blankSession();
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  private again = false;
  private closed = false;
  private paused = false;
  private screenAskedAt = 0;
  private saving = true;
  private failed?: (error: string) => void;

  constructor(private readonly t: ReadTarget, private readonly conn: () => Conn | undefined, private readonly db: Driver | null,
              private readonly onUpdate: (s: { messages: any[]; note: string; clipped: boolean; meta: any; path: string; reading: boolean; error?: string }) => void) {
    this.key = sessionKey(t.machineId, t.address, t.createdMs);
    // the transcript cache keeps its own per-machine key (unchanged, so cached transcripts survive)
    this.cacheKey = `${t.address}@${t.createdMs}`;
  }

  open() {
    this.restore();
    if (!this.paused) {
      background(this.read());
      this.timer = setInterval(() => background(this.read()), ON_SCREEN_MS);
    }
  }

  /** Pauses polling while the chat isn't shown (Terminal view); resumes with a fresh read when shown again. */
  setPaused(paused: boolean) {
    if (this.closed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      return;
    }
    background(this.read());
    if (!this.timer) this.timer = setInterval(() => background(this.read()), ON_SCREEN_MS);
  }

  /**
   * Reads the session once and gives it as it is then, or as it was cached when it can't be read (`fresh` says which).
   * Nothing is saved: the session's open chat may be reading too, and both would add the same entries.
   */
  async once() {
    this.saving = false;
    this.restore();
    let error: string | undefined;
    this.failed = (e) => { error = e; };
    await this.read();
    const { messages, path } = this.session;
    return { messages, path, fresh: Boolean(this.conn()) && !error };
  }

  private restore() {
    const cached = this.db ? loadCached(this.db, this.t.machineId, this.cacheKey) : null;
    if (cached) {
      this.session = blankSession(cached.path, cached.hint);
      applyRead(this.session, { path: cached.path, hint: cached.hint, offset: cached.offset, leaf: cached.leaf, reset: true, need: false, meta: cached.meta, note: "", added: cached.entries });
      this.emit(true);
    }
  }

  /** The sessions the agent reports for its terminal now (recordedSessions): they change with a /new. */
  setRecorded(ids: string[]) { this.t.recorded = ids; }

  /** hc reported a change in this terminal (status, turn, title): read now unless paused in Terminal view. */
  poke() { this.screenAskedAt = 0; if (!this.paused) background(this.read()); }

  /** Stops reading; a read still on its way when the view closes saves and shows nothing. */
  close() { this.closed = true; if (this.timer) clearInterval(this.timer); this.timer = null; }

  async read(): Promise<boolean> {
    if (this.closed) return false;
    if (this.inFlight) { this.again = true; return false; }
    const conn = this.conn();
    if (!conn) return false;
    this.inFlight = true;
    try {
      const s = this.session;
      const at = { offset: s.offset, path: s.path, hint: s.hint, leaf: s.leaf };
      let r = await execKept(conn, "reader", READER_PROGRAM, readerArgsFor(this.t, at), 20, 45_000);
      if (this.closed) return false;
      // Several sessions could be this terminal's: the reader tells them apart by what the screen shows.
      if (r?.code === 0 && /^NEED\|screen/m.test(decode(r.stdout)) && Date.now() - this.screenAskedAt >= SCREEN_EVERY_MS) {
        this.screenAskedAt = Date.now();
        const shown = (await conn.call("terminal.read", { terminal: this.t.address, lines: 40 }).catch(() => null))?.text ?? "";
        if (this.closed) return false;
        r = await execKept(conn, "reader", READER_PROGRAM, readerArgsFor(this.t, { ...at, screen: String(shown).slice(-3000) }), 20, 45_000);
        if (this.closed) return false;
      }
      const update = parseReader(decode(r?.stdout));
      if (r?.code !== 0 && !update.added.length && !update.path) throw Object.assign(new Error(decode(r?.stderr).slice(-300) || "reader failed"), { code: "reader" });
      const prevPath = s.path, prevOffset = s.offset, prevHint = s.hint, prevLeaf = s.leaf;
      const changed = applyRead(s, update);
      const shouldSave = changed || update.added.length > 0 || update.reset
        || s.path !== prevPath || s.offset !== prevOffset || s.hint !== prevHint || s.leaf !== prevLeaf;
      if (this.db && this.saving && shouldSave && (update.added.length || update.reset || update.path)) {
        saveRead(this.db, this.t.machineId, this.cacheKey, update);
      }
      if (changed) this.emit(false);
      return changed;
    } catch (e) {
      this.failed?.((e as Error).message);
      if (!this.closed) this.emit(false, (e as Error).message);
      return false;
    } finally {
      this.inFlight = false;
      if (this.again && !this.closed) { this.again = false; background(this.read()); }
    }
  }

  private emit(fromCache: boolean, error?: string) {
    const s = this.session;
    this.onUpdate({ messages: s.messages, note: s.note, clipped: s.clipped, meta: s.meta, path: s.path, reading: fromCache, error });
  }
}
