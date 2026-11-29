/**
 * hc's framed protocol (generation 1): after a plain-JSON `hello { framed: true }` line, every frame is
 * [channel u32 LE][kind u8][len u32 LE][payload]. Channel 0 carries JSON-RPC both ways; terminal.attach and
 * events.subscribe answer with a channel of their own. Verified against hc 0.1.18 (.local/research/probes/framed_mux.py).
 */
export const HEADER_BYTES = 9;
export const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const KIND = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5, AUTOMATIC_INPUT: 6 };

const enc = new TextEncoder();

/**
 * One frame as bytes. `payload` is bytes or a string (UTF-8).
 * @param {number} channel
 * @param {number} kind
 * @param {Uint8Array | string} [payload]
 * @returns {Uint8Array}
 */
export function encodeFrame(channel, kind, payload = new Uint8Array(0)) {
  const body = typeof payload === "string" ? enc.encode(payload) : payload;
  if (body.length > MAX_PAYLOAD_BYTES) throw Object.assign(new Error(`frame of ${body.length} bytes is over hc's limit`), { kind: "invalid_frame" });
  const out = new Uint8Array(HEADER_BYTES + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, channel, true);
  out[4] = kind;
  view.setUint32(5, body.length, true);
  out.set(body, HEADER_BYTES);
  return out;
}

/**
 * u32 LE payloads: a CREDIT's byte count, a RESIZE's cols/rows.
 * @param {...number} values
 * @returns {Uint8Array}
 */
/** Values as consecutive u16 little-endian (a RESIZE frame's cols and rows). */
export function u16(...values) {
  const out = new Uint8Array(2 * values.length);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint16(2 * i, Math.max(0, Math.min(0xffff, v)), true));
  return out;
}

export function u32(...values) {
  const out = new Uint8Array(4 * values.length);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint32(4 * i, v, true));
  return out;
}

/**
 * A decoder that takes bytes as they arrive (split or several frames at once) and calls `onFrame({channel, kind,
 * payload})` per whole frame; a length past hc's limit calls `onInvalid` and stops.
 */
export function frameDecoder(onFrame, onInvalid = () => {}) {
  let buf = new Uint8Array(0);
  let dead = false;
  return (chunk) => {
    if (dead) return;
    if (buf.length === 0) buf = chunk;
    else { const next = new Uint8Array(buf.length + chunk.length); next.set(buf); next.set(chunk, buf.length); buf = next; }
    let at = 0;
    while (buf.length - at >= HEADER_BYTES) {
      const view = new DataView(buf.buffer, buf.byteOffset + at, HEADER_BYTES);
      const len = view.getUint32(5, true);
      if (len > MAX_PAYLOAD_BYTES) { dead = true; onInvalid(`a ${len}-byte frame is over hc's limit`); return; }
      if (buf.length - at < HEADER_BYTES + len) break;
      onFrame({ channel: view.getUint32(0, true), kind: buf[at + 4], payload: buf.slice(at + HEADER_BYTES, at + HEADER_BYTES + len) });
      at += HEADER_BYTES + len;
    }
    buf = buf.slice(at);
  };
}
