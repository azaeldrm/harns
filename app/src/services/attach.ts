import type { HcStreams } from "@/services/hc";

type Opener = Pick<HcStreams, "open">;
import { base64ToBytes, bytesToBase64 } from "@/services/base64";
export type AttachView = { feed(base64: string): void };

const b64 = { encode: bytesToBase64, decode: base64ToBytes };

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

  /** `size`: the view's last measured size (kept by the pane across reconnects), else 80×24 until it measures. */
  constructor(private readonly conn: () => Opener | undefined, private readonly terminal: string, private readonly view: AttachView,
              private readonly display?: object, size?: { cols: number; rows: number } | null) {
    this.size = size ? { ...size } : { cols: 80, rows: 24 };
  }

  async open(resumed = false) {
    const conn = this.conn();
    if (!conn || this.closed) return;
    const gen = ++this.gen;
    const asked = { ...this.size };
    const stream = await conn.open("terminal.attach", {
      terminal: this.terminal, cols: asked.cols, rows: asked.rows, history: 1000, resize_notifications: true, resumed,
      ...(this.display ? { display: this.display } : {}),
    }, {
      onData: (bytes: Uint8Array) => { if (gen === this.gen) this.view.feed(b64.encode(bytes)); },
      onClose: () => { if (this.stream === stream) this.stream = null; },
    }, 45_000);
    // left, or attached again, while this attach was on its way: close the stream it opened instead of leaking it
    if (this.closed || gen !== this.gen) { await stream?.close(); return; }
    this.stream = stream;
    // The view may have measured itself while the attach was on its way: send the size it has now.
    if (this.size.cols !== asked.cols || this.size.rows !== asked.rows) this.stream?.resize(this.size.cols, this.size.rows);
  }

  /** Bytes the person typed (Base64 from the native view, or text from the key bar). */
  input(data: string | Uint8Array) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    this.stream?.write(bytes);
  }

  /** Base64 from the native view's onInput. */
  inputBase64(data: string) { this.input(b64.decode(data)); }

  resize(cols: number, rows: number) {
    this.size = { cols, rows };
    this.stream?.resize(cols, rows);
  }

  /** Send the view's size again, so the terminal fits this view after another viewer sized it. */
  reclaim() { this.stream?.resize(this.size.cols, this.size.rows); }

  /** The terminal restarted (hc's `restarted` event): the old stream ended, attach again. */
  async restarted() { this.stream = null; await this.open(true); }

  async close() {
    this.closed = true;
    const s = this.stream;
    this.stream = null;
    await s?.close();
  }
}
