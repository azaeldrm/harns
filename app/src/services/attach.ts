import type { HcStreams } from "@/services/hc";

type Opener = Pick<HcStreams, "open">;
import { base64ToBytes, bytesToBase64 } from "@/services/base64";
export type AttachView = { feed(base64: string): void };

const b64 = { encode: bytesToBase64, decode: base64ToBytes };

/** While batching, output reaches the view this often. */
export const BATCH_MS = 1000;
/** While batching, how long output goes straight through after typing, a resize or an attach. */
export const LIVE_MS = 1000;
/** While batching, this much held output goes to the view at once. */
export const BATCH_MAX_BYTES = 1 << 20;
/** After an attach or a resize, output is held until it pauses this long, then drawn at once. */
export const SETTLE_QUIET_MS = 300;
/** A paint is held at most this long after its first byte (or after a resize that brings none). */
export const SETTLE_MAX_MS = 1500;
/** A synchronized update (DEC mode 2026) is held at most this long, or this many bytes, if its end never comes. */
export const SYNC_MAX_MS = 10_000;
export const SYNC_MAX_BYTES = 16 << 20;

// after ESC: cursor position, device attributes, status and mode reports, OSC and DCS answers
const REPLY = /^(\[[?>]?[\d;$]*[Rcnty]|[\]P].)/;
const SYNC_BEGIN = "\u001b[?2026h", SYNC_END = "\u001b[?2026l";
/** One character per byte, to look for marks in. */
const latin1 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return text;
};
/** The emulator's answers to a program's queries come out of the view as input too: they aren't the person typing. */
const isReply = (bytes: Uint8Array) => bytes[0] === 0x1b && REPLY.test(new TextDecoder().decode(bytes.subarray(1)));

/**
 * One terminal on screen (SPEC §5.5): hc's attach stream fed to the native view (CREDIT returned for each chunk), the
 * view's input sent as DATA, its size as RESIZE; CLOSE when it leaves; after the terminal restarts, attach again with
 * `resumed`. hc sizes the terminal for the viewer active last (attach, typing, resize, focus): reclaim() takes it back.
 * An attach's first paint (history and screen, which comes in pieces over SSH) and the redraw a resize sets off are held
 * until the output pauses and drawn at once, so the view opens at the bottom rather than scrolling through the history.
 * A synchronized update (`ESC[?2026h` … `ESC[?2026l`, which Termux's emulator ignores) is held to its end and drawn at
 * once too: an agent resized to the phone reprints its whole conversation in one, and over SSH it takes seconds to come.
 */
export class AttachSession {
  private stream: any = null;
  private size: { cols: number; rows: number };
  private closed = false;
  /** Bumped by each attach: only the newest one's stream feeds the view, so two in flight never both draw. */
  private gen = 0;
  private batching = false;
  /** Output not yet given to the view (batching), and the timer that will give it. */
  private held: Uint8Array[] = [];
  private heldBytes = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private liveUntil = 0;
  /** Holding a paint: until when at most (0 until its first byte), and the timer that ends it. */
  private settling = false;
  private settleDeadline = 0;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Inside a synchronized update; the end of the last chunk (a mark may be split across two); output held for one. */
  private inSync = false;
  private syncTail = "";
  private syncHeld = false;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  /** An attach's paint is held until the program's first update after it, then drawn while the update is held. */
  private showPaint = false;

  /** `size`: the view's last measured size (kept by the pane across reconnects), else 80×24 until it measures. */
  constructor(private readonly conn: () => Opener | undefined, private readonly terminal: string, private readonly view: AttachView,
              private readonly display?: object, size?: { cols: number; rows: number } | null) {
    this.size = size ? { ...size } : { cols: 80, rows: 24 };
  }

  async open(resumed = false) {
    const conn = this.conn();
    if (!conn || this.closed) return;
    this.release(); // the last stream's output goes first, whole or not: its end isn't coming
    this.inSync = false;
    this.syncTail = "";
    const gen = ++this.gen;
    this.settle(true);
    let first = true;
    const asked = { ...this.size };
    const stream = await conn.open("terminal.attach", {
      terminal: this.terminal, cols: asked.cols, rows: asked.rows, history: 1000, resize_notifications: true, resumed,
      ...(this.display ? { display: this.display } : {}),
    }, {
      onData: (bytes: Uint8Array) => {
        if (gen !== this.gen) return;
        if (first) { first = false; this.goLive(); } // once the paint is drawn, what follows isn't batched for a moment
        this.output(bytes);
      },
      onClose: () => { if (this.stream === stream) this.stream = null; },
    }, 45_000);
    // left, or attached again, while this attach was on its way: close the stream it opened instead of leaking it
    if (this.closed || gen !== this.gen) { await stream?.close(); return; }
    this.stream = stream;
    // The view may have measured itself while the attach was on its way: send the size it has now.
    if (this.size.cols !== asked.cols || this.size.rows !== asked.rows) this.stream?.resize(this.size.cols, this.size.rows);
  }

  /**
   * E Ink: give output to the view once a second rather than as it arrives, still at once for a moment after the person
   * types (a resize's redraw is drawn once, when it pauses). hc's credit is returned as chunks arrive either way, so
   * the program is never held up.
   */
  setBatching(on: boolean) {
    this.batching = on;
    if (!on && !this.holding) this.flush();
  }

  private output(bytes: Uint8Array) {
    if (!this.closed && this.settling && this.showPaint) bytes = this.drawPaint(bytes);
    const start = this.trackSync(bytes);
    if (!this.closed && this.inSync) {
      if (!this.syncHeld) {
        // what came before the update is whole: draw it now, the update at its end
        if (start > 0) { this.held.push(bytes.subarray(0, start)); this.heldBytes += start; bytes = bytes.subarray(start); }
        if (!this.settling) this.release();
      }
      this.holdSync(bytes);
      return;
    }
    if (this.settling && !this.closed) { this.hold(bytes); return; }
    if (this.syncHeld && !this.closed) { this.held.push(bytes); this.heldBytes += bytes.length; this.release(); return; }
    if (!this.batching) { this.view.feed(b64.encode(bytes)); return; }
    if (this.closed) return;
    this.held.push(bytes);
    this.heldBytes += bytes.length;
    if (Date.now() < this.liveUntil || this.heldBytes >= BATCH_MAX_BYTES) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), BATCH_MS);
  }

  private flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.held.length) return;
    const all = new Uint8Array(this.heldBytes);
    let at = 0;
    for (const chunk of this.held) { all.set(chunk, at); at += chunk.length; }
    this.held = [];
    this.heldBytes = 0;
    this.view.feed(b64.encode(all));
  }

  /**
   * Hold output until it pauses (SETTLE_QUIET_MS), at most SETTLE_MAX_MS from its first byte. `waitForOutput`: an
   * attach, whose paint may take a while to start; else (a resize) the hold ends after SETTLE_MAX_MS if nothing comes.
   */
  private settle(waitForOutput: boolean) {
    this.settling = true;
    this.showPaint = waitForOutput;
    this.settleDeadline = 0;
    this.clearSettleTimer();
    if (!waitForOutput) this.settleTimer = setTimeout(() => this.settled(), SETTLE_MAX_MS);
  }

  /**
   * After an attach, the first update is the program redrawing for the new size (hc's paint has none): what came before it
   * shows now, and the redraw is held until it's in. Cut at the first update, not the last: between two of them
   * Antigravity clears the screen, which would show blank. Returns what is left of `bytes`.
   */
  private drawPaint(bytes: Uint8Array) {
    const begin = (this.syncTail + latin1(bytes)).indexOf(SYNC_BEGIN);
    if (begin < 0) return bytes;
    const cut = Math.max(0, begin - this.syncTail.length); // 0: the mark began in the last chunk
    const paint = bytes.subarray(0, cut);
    this.trackSync(paint);
    if (cut) { this.held.push(paint); this.heldBytes += cut; }
    this.showPaint = false;
    this.settleDeadline = 0;
    this.clearSettleTimer();
    this.flush();
    return bytes.subarray(cut);
  }

  /**
   * Whether the output is inside a synchronized update after `bytes` (the last begin or end mark in them decides), and
   * where in `bytes` the open update began: -1 if not in them (before them, or its mark split across two chunks).
   */
  private trackSync(bytes: Uint8Array) {
    const text = this.syncTail + latin1(bytes);
    const begin = text.lastIndexOf(SYNC_BEGIN), end = text.lastIndexOf(SYNC_END);
    if (begin >= 0 || end >= 0) this.inSync = begin > end;
    const start = this.inSync && begin > end ? begin - this.syncTail.length : -1;
    this.syncTail = text.slice(-7);
    return start;
  }

  private holdSync(bytes: Uint8Array) {
    this.held.push(bytes);
    this.heldBytes += bytes.length;
    this.syncHeld = true;
    this.clearSettleTimer();
    if (this.heldBytes >= SYNC_MAX_BYTES) { this.inSync = false; this.release(); return; }
    this.syncTimer ??= setTimeout(() => { this.inSync = false; this.release(); }, SYNC_MAX_MS);
  }

  private hold(bytes: Uint8Array) {
    this.held.push(bytes);
    this.heldBytes += bytes.length;
    const now = Date.now();
    if (!this.settleDeadline) this.settleDeadline = now + SETTLE_MAX_MS;
    this.clearSettleTimer();
    if (now >= this.settleDeadline || this.heldBytes >= BATCH_MAX_BYTES) this.settled();
    else this.settleTimer = setTimeout(() => this.settled(), Math.min(SETTLE_QUIET_MS, this.settleDeadline - now));
  }

  /** The paint is in: draw what is held, unless a synchronized update is still coming (then at its end). */
  private settled() {
    this.clearSettleTimer();
    if (!this.settling) return;
    this.settling = false;
    if (!this.inSync) this.release();
  }

  /** Stop holding (the paint or update is in, the person typed, or the view is left) and draw what is held. */
  private release() {
    this.clearSettleTimer();
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
    this.settling = false;
    this.syncHeld = false;
    this.flush();
  }

  private clearSettleTimer() {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }

  private get holding() { return this.settling || this.syncHeld; }

  /** The person did something: show what is held, and what follows as it comes. */
  private goLive() {
    if (!this.holding) this.flush();
    this.liveUntil = Date.now() + LIVE_MS;
  }

  /** Bytes the person typed (Base64 from the native view, or text from the key bar). */
  input(data: string | Uint8Array) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    if (!isReply(bytes)) { if (this.holding) this.release(); this.goLive(); }
    this.stream?.write(bytes);
  }

  /** Base64 from the native view's onInput. */
  inputBase64(data: string) { this.input(b64.decode(data)); }

  resize(cols: number, rows: number) {
    this.size = { cols, rows };
    this.goLive();
    if (this.stream) this.settle(false);
    this.stream?.resize(cols, rows);
  }

  /** Send the view's size again, so the terminal fits this view after another viewer sized it. */
  reclaim() {
    this.goLive();
    if (this.stream) this.settle(false);
    this.stream?.resize(this.size.cols, this.size.rows);
  }

  /** The terminal restarted (hc's `restarted` event): the old stream ended, attach again. */
  async restarted() { this.stream = null; await this.open(true); }

  async close() {
    this.release();
    this.closed = true;
    const s = this.stream;
    this.stream = null;
    await s?.close();
  }
}
