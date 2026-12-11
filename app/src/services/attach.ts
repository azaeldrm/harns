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

// after ESC: cursor position, device attributes, status and mode reports, OSC and DCS answers
const REPLY = /^(\[[?>]?[\d;$]*[Rcnty]|[\]P].)/;
/** The emulator's answers to a program's queries come out of the view as input too: they aren't the person typing. */
const isReply = (bytes: Uint8Array) => bytes[0] === 0x1b && REPLY.test(new TextDecoder().decode(bytes.subarray(1)));

/**
 * One terminal on screen (SPEC §5.5): hc's attach stream fed to the native view (CREDIT returned for each chunk), the
 * view's input sent as DATA, its size as RESIZE; CLOSE when it leaves; after the terminal restarts, attach again with
 * `resumed`. hc sizes the terminal for the viewer active last (attach, typing, resize, focus): reclaim() takes it back.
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

  /** `size`: the view's last measured size (kept by the pane across reconnects), else 80×24 until it measures. */
  constructor(private readonly conn: () => Opener | undefined, private readonly terminal: string, private readonly view: AttachView,
              private readonly display?: object, size?: { cols: number; rows: number } | null) {
    this.size = size ? { ...size } : { cols: 80, rows: 24 };
  }

  async open(resumed = false) {
    const conn = this.conn();
    if (!conn || this.closed) return;
    this.flush(); // the last stream's output goes first
    const gen = ++this.gen;
    let first = true;
    const asked = { ...this.size };
    const stream = await conn.open("terminal.attach", {
      terminal: this.terminal, cols: asked.cols, rows: asked.rows, history: 1000, resize_notifications: true, resumed,
      ...(this.display ? { display: this.display } : {}),
    }, {
      onData: (bytes: Uint8Array) => {
        if (gen !== this.gen) return;
        if (first) { first = false; this.goLive(); } // the history and the first screen draw at once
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
   * types or resizes. hc's credit is returned as chunks arrive either way, so the program is never held up.
   */
  setBatching(on: boolean) {
    this.batching = on;
    if (!on) this.flush();
  }

  private output(bytes: Uint8Array) {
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

  /** The person did something: show what is held, and what follows as it comes. */
  private goLive() {
    this.flush();
    this.liveUntil = Date.now() + LIVE_MS;
  }

  /** Bytes the person typed (Base64 from the native view, or text from the key bar). */
  input(data: string | Uint8Array) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    if (!isReply(bytes)) this.goLive();
    this.stream?.write(bytes);
  }

  /** Base64 from the native view's onInput. */
  inputBase64(data: string) { this.input(b64.decode(data)); }

  resize(cols: number, rows: number) {
    this.size = { cols, rows };
    this.goLive();
    this.stream?.resize(cols, rows);
  }

  /** Send the view's size again, so the terminal fits this view after another viewer sized it. */
  reclaim() {
    this.goLive();
    this.stream?.resize(this.size.cols, this.size.rows);
  }

  /** The terminal restarted (hc's `restarted` event): the old stream ended, attach again. */
  async restarted() { this.stream = null; await this.open(true); }

  async close() {
    this.flush();
    this.closed = true;
    const s = this.stream;
    this.stream = null;
    await s?.close();
  }
}
