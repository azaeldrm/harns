import { HcConnection } from "@harns/core/hc/connection.js";
import { applyEvent, fromSnapshot } from "@harns/core/model/terminals.js";
import type { MachineState } from "@/stores/machines";
import type { OpenTransport, Transport } from "./transport";

export type TerminalsState = { seq: number; terminals: Record<string, any> };
export type MachineEvents = {
  onState(state: MachineState, detail?: string): void;
  onTerminals(state: TerminalsState): void;
  onHello?(hello: { version: string; core: { id?: string } }): void;
};

/** Reconnect waits after a lost link (seconds), then 30 s from there on. */
export const BACKOFF_S = [1, 2, 5, 10, 30];
/** How long a link stays up after the app goes to the background, unless the watcher holds it. */
export const BACKGROUND_CLOSE_MS = 60_000;
const NEEDED = ["framed", "attach", "events"];

/**
 * One machine's link: connecting → connected (hello, features check, events.subscribe) → on loss, reconnect with
 * backoff; `incompatible` when its hc lacks what harns needs. Feeds the terminal store from hc's events.
 */
export class MachineService {
  conn: HcConnection | null = null;
  private transport: Transport | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private watched = false;
  /** Whether `timer` is the background close (rather than a reconnect). */
  private closing = false;
  private state: TerminalsState = { seq: 0, terminals: {} };

  constructor(private readonly open: OpenTransport, private readonly events: MachineEvents,
              private readonly clock = { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (t: any) => clearTimeout(t) }) {}

  start() {
    this.stopped = false;
    void this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.transport?.close();
    this.transport = null;
    this.conn?.fail();
    this.conn = null;
  }

  /** The app went to the background: close in a minute unless the watcher holds the link. */
  background() {
    if (this.watched) return;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.closing = true;
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.closing = false; this.stop(); this.events.onState("offline", "paused in the background"); }, BACKGROUND_CLOSE_MS);
  }

  /** Back in the foreground: cancel a pending close, reconnect if the link was closed. */
  foreground() {
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.closing = false;
    if (!this.conn) this.start();
  }

  /** The watcher holds (or lets go of) this link; let go while in the background, it closes in a minute as usual. */
  setWatched(on: boolean, background = false) {
    this.watched = on;
    // The app went to the background (scheduling the minute's close) just before the watcher took the link: cancel that
    // close, or the watched link drops after 60 s. A pending reconnect stays.
    if (on && this.timer && this.closing) { this.clock.clearTimeout(this.timer); this.timer = null; this.closing = false; }
    if (!on && background) this.background();
  }

  private async connect() {
    this.events.onState("connecting");
    let conn: HcConnection | null = null;
    let dead = false; // this attempt's transport closed: abandon the attempt wherever it is
    try {
      const transport = await this.open({
        onData: (b) => conn?.receive(b),
        onClosed: (reason) => { dead = true; if (this.transport === transport || !conn) this.lost(reason); },
      });
      if (dead || this.stopped) { transport.close(); return; }
      this.transport = transport;
      conn = new HcConnection(transport);
      this.conn = conn;
      const hello = await conn.hello();
      if (dead) return;
      const missing = NEEDED.filter((f) => !hello.features?.includes(f));
      if (hello.generation !== 1 || missing.length) {
        this.events.onState("incompatible", `hc ${hello.version}: needs ${missing.join(", ") || "protocol generation 1"}`);
        this.stopped = true;
        this.transport.close();
        return;
      }
      this.events.onHello?.(hello);
      const sub = await conn.open("events.subscribe", {}, {
        onData: (bytes: Uint8Array) => this.onEvents(bytes),
        onClose: () => this.lost("events closed"),
      });
      if (dead) return;
      this.state = fromSnapshot(sub.result);
      this.attempt = 0;
      this.events.onTerminals(this.state);
      this.events.onState("connected");
    } catch (e) {
      if (!dead) this.lost((e as { code?: string; kind?: string }).code ?? (e as { kind?: string }).kind ?? "error");
    }
  }

  private lineBuf = "";
  private dec = new TextDecoder();
  private onEvents(bytes: Uint8Array) {
    this.lineBuf += this.dec.decode(bytes, { stream: true });
    let nl: number;
    let changed = false;
    while ((nl = this.lineBuf.indexOf("\n")) >= 0) {
      const line = this.lineBuf.slice(0, nl);
      this.lineBuf = this.lineBuf.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.method === "event" && msg.params) { this.state = applyEvent(this.state, msg.params); changed = true; }
    }
    if (changed) this.events.onTerminals(this.state);
  }

  private lost(reason: string) {
    if (this.stopped) return;
    if (reason === "host_key_changed" || reason === "auth_failed") {
      this.stopped = true;
      this.events.onState(reason === "host_key_changed" ? "incompatible" : "offline", reason);
      return;
    }
    const conn = this.conn;
    this.conn = null; // detach first: failing it notifies the events stream, which reports the loss again
    this.transport = null;
    conn?.fail();
    if (this.timer) return; // a reconnect is already scheduled for this loss
    const wait = BACKOFF_S[Math.min(this.attempt, BACKOFF_S.length - 1)];
    this.attempt++;
    this.events.onState("connecting", `retrying in ${wait}s (${reason})`);
    this.timer = this.clock.setTimeout(() => { this.timer = null; if (!this.conn && !this.stopped) void this.connect(); }, wait * 1000);
  }
}
