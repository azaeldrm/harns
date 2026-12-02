import { test } from "node:test";
import assert from "node:assert/strict";
import { KIND, MAX_PAYLOAD_BYTES, encodeFrame, frameDecoder, u32 } from "../hc/frames.js";

const collect = () => { const got = []; return { got, dec: frameDecoder((f) => got.push(f)) }; };

test("every kind round-trips", () => {
  for (const kind of Object.values(KIND)) {
    const { got, dec } = collect();
    dec(encodeFrame(7, kind, "payload-" + kind));
    assert.equal(got.length, 1);
    assert.equal(got[0].channel, 7); assert.equal(got[0].kind, kind);
    assert.equal(new TextDecoder().decode(got[0].payload), "payload-" + kind);
  }
});

test("a frame split at every byte offset decodes the same", () => {
  const frame = encodeFrame(2, KIND.DATA, "hello, terminal");
  for (let cut = 1; cut < frame.length; cut++) {
    const { got, dec } = collect();
    dec(frame.slice(0, cut)); dec(frame.slice(cut));
    assert.equal(got.length, 1, `cut ${cut}`);
    assert.equal(new TextDecoder().decode(got[0].payload), "hello, terminal");
  }
});

test("three frames in one chunk decode as three", () => {
  const parts = [encodeFrame(0, 0, "{}"), encodeFrame(1, KIND.CREDIT, u32(42)), encodeFrame(2, KIND.CLOSE)];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  const { got, dec } = collect();
  dec(all);
  assert.deepEqual(got.map((f) => [f.channel, f.kind]), [[0, 0], [1, KIND.CREDIT], [2, KIND.CLOSE]]);
  assert.equal(new DataView(got[1].payload.buffer).getUint32(0, true), 42);
});

test("an oversize length is invalid", () => {
  const header = new Uint8Array(9); new DataView(header.buffer).setUint32(5, MAX_PAYLOAD_BYTES + 1, true);
  let why = "";
  frameDecoder(() => {}, (w) => { why = w; })(header);
  assert.match(why, /over hc's limit/);
  assert.throws(() => encodeFrame(0, 0, new Uint8Array(MAX_PAYLOAD_BYTES + 1)), (e) => e.kind === "invalid_frame");
});
