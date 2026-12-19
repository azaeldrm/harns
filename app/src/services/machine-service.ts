import { HcConnection } from "@harns/core/hc/connection.js";
import { applyEvent, fromMissed, fromSnapshot } from "@harns/core/model/terminals.js";
import type { MachineState } from "@/stores/machines";
import type { OpenTransport, Transport } from "./transport";
import { background } from "@/services/background";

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
  /** Closed by pause(), so resume() may start it. */
  private paused = false;
  private watched = false;
  /** Whether `timer` is the background close (rather than a reconnect). */
  private closing = false;
  private state: TerminalsState = { seq: 0, terminals: {} };
  /** Bumped by every attempt and by stop(): an attempt that is no longer the current one abandons itself. */
  private gen = 0;
  private connecting = false;

  constructor(private readonly open: OpenTransport, private readonly events: MachineEvents,
              private readonly clock = { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (t: any) => clearTimeout(t) }) {}

  start() {
    this.stopped = false;
    this.paused = false;
    background(this.connect());
  }

  stop() {
    this.stopped = true;
    this.attempt = 0;
    this.gen++;
    this.connecting = false;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.transport?.close();
    this.transport = null;
    this.conn?.fail();
    this.conn = null;
  }

  /** Attempts that failed since the link was last up or started. */
  get failures() { return this.attempt; }

  /** The app went to the background: close in a minute unless the watcher holds the link. */
  background() {
    if (this.watched) return;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.closing = true;
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.closing = false; this.pause(); }, BACKGROUND_CLOSE_MS);
  }

  /** Closes the link until foreground(), unless the watcher holds it. */
  pause() {
    if (this.watched) return;
    this.stop();
    this.paused = true;
    this.events.onState("offline", "paused in the background");
  }

  /** Needed while the app may be in the background: a pending close is dropped and a paused link starts. A lost one keeps its own retries. */
  resume() {
    if (this.timer && this.closing) { this.clock.clearTimeout(this.timer); this.timer = null; this.closing = false; }
    if (this.paused) this.start();
  }

  /** Back in the foreground: cancel a pending close, reconnect if the link was closed. */
  foreground() {
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.closing = false;
    if (!this.conn && !this.connecting) this.start();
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
    if (this.connecting) return;
    const gen = ++this.gen;
    this.connecting = true;
    // a new link starts with a clean event parser: a half line from the last link must not prefix this one's first event
    this.lineBuf = "";
    this.dec = new TextDecoder();
    this.events.onState("connecting");
    let conn: HcConnection | null = null;
    let dead = false; // this attempt's transport closed: abandon the attempt wherever it is
    const stale = () => dead || gen !== this.gen;
    let transport: Transport | null = null;
    try {
      transport = await this.open({
        onData: (b) => conn?.receive(b),
        onClosed: (reason) => { dead = true; if (gen === this.gen) this.lost(reason); },
      });
      if (stale() || this.stopped) { transport.close(); if (gen === this.gen) this.connecting = false; return; }
      this.transport = transport;
      // 30 s, not hc's usual 10: over a relayed tailnet path a phone sees seconds per round trip, and an answer that comes
      // after its caller gave up is a request lost (a send reported as failed, a terminal that never opens)
      conn = new HcConnection(transport, { timeoutMs: 30_000 });
      this.conn = conn;
      const hello = await conn.hello();
      if (stale()) return;
      const missing = NEEDED.filter((f) => !hello.features?.includes(f));
      if (hello.generation !== 1 || missing.length) {
        this.events.onState("incompatible", `hc ${hello.version}: needs ${missing.join(", ") || "protocol generation 1"}`);
        this.stopped = true;
        this.connecting = false;
        this.transport.close();
        return;
      }
      this.events.onHello?.(hello);
      this.lineBuf = ""; // a partial line from the last link would spoil this one's first
      this.early = []; // events that arrive before the snapshot's reply wait for it
      this.earlyBase = null;
      const sub = await conn.open("events.subscribe", {}, {
        onData: (bytes: Uint8Array) => this.onEvents(bytes),
        onClose: () => { if (gen === this.gen) this.lost("events closed"); },
      });
      if (stale()) return;
      this.connecting = false;
      // a missed notice parsed with the reply brought a newer snapshot: it's the base, not the reply's
      this.state = (this.early ?? []).reduce(applyEvent, this.earlyBase ?? fromSnapshot(sub.result)); // older ones drop by seq
      this.early = null; this.earlyBase = null;
      this.attempt = 0;
      this.events.onTerminals(this.state);
      this.events.onState("connected");
    } catch (e) {
      if (!stale()) this.lost((e as { code?: string; kind?: string }).code ?? (e as { kind?: string }).kind ?? "error");
      else if (gen !== this.gen) transport?.close();
    }
  }

  private lineBuf = "";
  private early: any[] | null = null;
  /** A missed notice's snapshot that came before the subscribe reply resumed: the state to start from. */
  private earlyBase: any = null;
  private dec = new TextDecoder();
  private onEvents(bytes: Uint8Array) {
    this.lineBuf += this.dec.decode(bytes, { stream: true });
    let nl: number;
    let changed = false;
    while ((nl = this.lineBuf.indexOf("\n")) >= 0) {
      const line = this.lineBuf.slice(0, nl);
      this.lineBuf = this.lineBuf.slice(nl + 1);
      if (!line.trim()) continue;
      let msg: any;
      try { msg = JSON.parse(line); } catch { continue; } // a malformed line is dropped, never thrown out of the native callback
      const missed = msg?.method === "missed" || (msg?.method === "event" && msg.params?.type === "missed");
      if (missed) {
        // hc dropped events for us (a slow link): take its fresh snapshot, or subscribe again for one
        const fresh = fromMissed(msg.params);
        if (!fresh) { this.lost("missed"); return; }
        if (this.early) { this.earlyBase = fresh; this.early = []; continue; } // the reply's snapshot is older: start from this one
        this.state = fresh; changed = true;
      } else if (msg?.method === "event" && msg.params) {
        if (this.early) { this.early.push(msg.params); continue; }
        this.state = applyEvent(this.state, msg.params); changed = true;
      }
    }
    if (changed) this.events.onTerminals(this.state);
  }

  private lost(reason: string) {
    this.connecting = false;
    if (this.stopped) return;
    if (reason === "host_key_changed" || reason === "auth_failed") {
      this.stopped = true;
      this.events.onState(reason === "host_key_changed" ? "incompatible" : "offline", reason);
      return;
    }
    const conn = this.conn, transport = this.transport;
    this.conn = null; // detach first: failing it notifies the events stream, which reports the loss again
    this.transport = null;
    this.gen++; // whatever this attempt was still awaiting is abandoned
    transport?.close(); // release the SSH link: a lost hc stream can leave the session open
    conn?.fail();
    if (this.timer) return; // a reconnect is already scheduled for this loss
    const wait = BACKOFF_S[Math.min(this.attempt, BACKOFF_S.length - 1)];
    this.attempt++;
    this.events.onState("connecting", `retrying in ${wait}s (${reason})`);
    this.timer = this.clock.setTimeout(() => { this.timer = null; if (!this.conn && !this.stopped) background(this.connect()); }, wait * 1000);
  }
}
