import type { HcMethod, HcMethods } from "@harns/core/hc/hc-api.generated";

/** What a stream's handlers are told: its bytes (terminal.attach) or lines (events.subscribe), and its end. */
export type StreamHandlers = { onData(bytes: Uint8Array): void; onClose?(reason?: unknown): void };

/** An open stream (core/hc/connection.js): input, a resize, close, and what the opening call returned. */
export type HcStream = { result?: any; write(bytes: Uint8Array): void; resize(cols: number, rows: number): void; close(): Promise<unknown> };

/**
 * One machine's hc, as the app calls it (core/hc/connection.js over SSH), typed by hc's own schema
 * (core/hc/hc-api.generated.d.ts, from hc-schema.json): a method's name and its params are checked, and its result is
 * what hc says it returns. The one connection type in the app (lint: no local `type Conn`).
 */
export type HcConn = {
  call<M extends HcMethod>(method: M, params: HcMethods[M]["params"], timeoutMs?: number): Promise<HcMethods[M]["result"]>;
};

/** An HcConn that also opens streams (terminal.attach, events.subscribe). */
export type HcStreams = HcConn & {
  open<M extends HcMethod>(method: M, params: HcMethods[M]["params"], handlers: StreamHandlers, timeoutMs?: number): Promise<HcStream>;
};
