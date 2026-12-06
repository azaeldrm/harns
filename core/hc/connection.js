import { KIND, encodeFrame, frameDecoder, u16, u32 } from "./frames.js";

/**
 * One framed connection to hc over a byte transport (a harns-ssh link running `hc connect`, or a child process in
 * tests): `transport.write(bytes)`, and the connection's `receive(bytes)` called with what arrives.
 * - `hello()` sends the plain JSON line and switches to frames;
 * - `call(method, params)` runs JSON-RPC on channel 0, many at once, matched by id, with a timeout;
 * - `open(method, params, handlers)` for terminal.attach / events.subscribe returns the stream's channel, with
 *   CREDIT returned for consumed DATA (automatic by default), RESIZE, FOCUS, AUTOMATIC_INPUT and CLOSE;
 * - errors carry hc's stable `data.kind` as `error.kind`.
 */
export class HcConnection {
  constructor(transport, { timeoutMs = 10000 } = {}) {
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.channels = new Map();
    this.framed = false;
    this.lineBuf = "";
    this.dec = new TextDecoder();
    this.decode = frameDecoder((f) => this.onFrame(f), (why) => this.fail(Object.assign(new Error(why), { kind: "invalid_frame" })));
  }

  /** Bytes from the transport. Before framing, one JSON line (the hello reply); after, frames. */
  receive(bytes) {
    if (this.framed) return this.decode(bytes);
    const text = this.dec.decode(bytes, { stream: true });
    const nl = text.indexOf("\n");
    if (nl < 0) { this.lineBuf += text; return; }
    const line = this.lineBuf + text.slice(0, nl);
    this.lineBuf = "";
    this.settle(JSON.parse(line));
    const rest = bytes.slice(new TextEncoder().encode(text.slice(0, nl + 1)).length);
    if (rest.length) this.decode(rest);
  }

  /**
   * The handshake; resolves with hc's hello result (generation, version, core, framed, methods, features). Framing is
   * switched on while the reply is parsed, so frames right behind it in the same chunk decode as frames.
   */
  async hello(params = {}) {
    const id = this.nextId++;
    const reply = this.wait(id, "hello", this.timeoutMs, (result) => { this.framed = Boolean(result?.framed); });
    this.transport.write(new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id, method: "hello", params: { generation: 1, framed: true, ...params } }) + "\n"));
    const result = await reply;
    this.framed = Boolean(result?.framed);
    return result;
  }

  /** `onResult(result)` runs synchronously while the reply is parsed, before any later frame is dispatched. */
  call(method, params = {}, timeoutMs = this.timeoutMs, onResult = null) {
    const id = this.nextId++;
    const reply = this.wait(id, method, timeoutMs, onResult);
    this.transport.write(encodeFrame(0, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", id, method, params })));
    return reply;
  }

  /**
   * Opens a stream (terminal.attach, events.subscribe); `handlers`: { onData(bytes), onClose(reason), credit:
   * "auto"|"manual" }. The channel is registered while hc's reply is parsed: its first DATA frame can share a chunk with
   * the reply, and waiting for the await to resume would drop it (and never credit it). RESIZE carries cols and rows as
   * u16 LE (hc ignores a u32 pair: checked against hc in the app's attach test).
   */
  async open(method, params, handlers, timeoutMs = this.timeoutMs) {
    let ch = null;
    const result = await this.call(method, params, timeoutMs, (r) => {
      ch = { id: r.channel, handlers, closing: null };
      this.channels.set(r.channel, ch);
    });
    const id = result.channel;
    const send = (kind, payload) => this.transport.write(encodeFrame(id, kind, payload));
    return {
      result,
      channel: id,
      write: (bytes) => send(KIND.DATA, bytes),
      automaticInput: (bytes) => send(result.automatic_input ? KIND.AUTOMATIC_INPUT : KIND.DATA, bytes),
      resize: (cols, rows) => send(KIND.RESIZE, u16(cols, rows)),
      focus: (on) => send(KIND.FOCUS, new Uint8Array([on ? 1 : 0])),
      credit: (bytes) => send(KIND.CREDIT, u32(bytes)),
      close: (timeoutMs = this.timeoutMs) => new Promise((resolve) => {
        const timer = setTimeout(() => { this.channels.delete(id); resolve("timeout"); }, timeoutMs);
        ch.closing = () => { clearTimeout(timer); resolve("closed"); };
        send(KIND.CLOSE);
      }),
    };
  }

  wait(id, method, timeoutMs = this.timeoutMs, onResult = null) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(Object.assign(new Error(`${method} timed out`), { kind: "timeout" })); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, onResult });
    });
  }

  /**
   * Settles the call a reply answers. A stream's reply that came after its caller gave up (a slow link) closes the
   * stream hc opened, or it would stay open with nobody reading it.
   */
  settle(msg) {
    const p = this.pending.get(msg.id);
    if (!p) {
      if (Number.isInteger(msg.result?.channel) && msg.result.channel > 0) this.transport.write(encodeFrame(msg.result.channel, KIND.CLOSE));
      return;
    }
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(Object.assign(new Error(msg.error.message), { kind: msg.error.data?.kind ?? "error", code: msg.error.code, data: msg.error.data }));
    else { p.onResult?.(msg.result); p.resolve(msg.result); }
  }

  onFrame({ channel, kind, payload }) {
    if (channel === 0) { if (kind === KIND.DATA) this.settle(JSON.parse(this.dec.decode(payload))); return; }
    const ch = this.channels.get(channel);
    if (!ch) return;
    if (kind === KIND.DATA) {
      ch.handlers.onData?.(payload);
      if (ch.handlers.credit !== "manual") this.transport.write(encodeFrame(channel, KIND.CREDIT, u32(payload.length)));
    } else if (kind === KIND.CLOSE) {
      this.channels.delete(channel);
      let reason = null;
      try { reason = payload.length ? JSON.parse(this.dec.decode(payload)) : null; } catch { reason = null; }
      if (ch.closing) ch.closing(); else ch.handlers.onClose?.(reason);
    } else if (kind === KIND.RESIZE || kind === KIND.FACTS) {
      ch.handlers.onControl?.(kind, payload);
    }
  }

  /**
   * The transport ended: every pending call and open stream fails. The tables are emptied first, so a handler that
   * reacts by failing again (or reconnecting) finds nothing left.
   */
  fail(error = Object.assign(new Error("connection lost"), { kind: "lost" })) {
    const pending = [...this.pending.values()], channels = [...this.channels.values()];
    this.pending.clear();
    this.channels.clear();
    for (const p of pending) { clearTimeout(p.timer); p.reject(error); }
    for (const ch of channels) ch.handlers.onClose?.({ lost: true });
  }
}
