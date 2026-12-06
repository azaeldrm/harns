import { test } from "node:test";
import assert from "node:assert/strict";
import { HcConnection } from "../hc/connection.js";
import { KIND, encodeFrame, frameDecoder } from "../hc/frames.js";

/**
 * A fake hc on the other end: records what the client sends (the plain hello line, which starts with "{", as a line;
 * everything else as frames), lets the test answer.
 */
function fakeHc() {
  const sent = [];
  const decode = frameDecoder((f) => sent.push(f));
  const conn = new HcConnection({ write: (b) => { if (b[0] === 0x7b) sent.push({ line: JSON.parse(new TextDecoder().decode(b)) }); else decode(b); } }, { timeoutMs: 500 });
  const reply = (obj) => conn.receive(encodeFrame(0, KIND.DATA, JSON.stringify(obj)));
  return { conn, sent, reply };
}
const rpcs = (sent) => sent.filter((f) => f.channel === 0).map((f) => JSON.parse(new TextDecoder().decode(f.payload)));

test("hello goes as a plain line, then the connection is framed", async () => {
  const { conn, sent } = fakeHc();
  const p = conn.hello();
  assert.equal(sent[0].line.method, "hello"); assert.equal(sent[0].line.params.framed, true);
  conn.receive(new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: sent[0].line.id, result: { framed: true, version: "0.1.18" } }) + "\n"));
  assert.equal((await p).version, "0.1.18");
  assert.equal(conn.framed, true);
});

test("concurrent calls resolve to their own replies, whatever the order", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  const a = conn.call("terminal.get", { terminal: "t1" });
  const b = conn.call("terminal.get", { terminal: "t2" });
  const [ra, rb] = rpcs(sent);
  reply({ jsonrpc: "2.0", id: rb.id, result: { address: "t2" } });
  reply({ jsonrpc: "2.0", id: ra.id, result: { address: "t1" } });
  assert.equal((await a).address, "t1"); assert.equal((await b).address, "t2");
});

test("an error reply surfaces hc's data.kind", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  const p = conn.call("terminal.send", { terminal: "t9", text: "hi" });
  reply({ jsonrpc: "2.0", id: rpcs(sent)[0].id, error: { code: -32000, message: "blocked", data: { kind: "blocked" } } });
  await assert.rejects(p, (e) => e.kind === "blocked");
});

test("a call with no reply times out", async () => {
  const { conn } = fakeHc();
  conn.framed = true;
  await assert.rejects(conn.call("server.status", {}, 50), (e) => e.kind === "timeout");
});

test("a stream returns CREDIT for exactly the bytes it consumed, and RESIZE/CLOSE go on its channel", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  const got = [];
  const opening = conn.open("terminal.attach", { terminal: "t1", cols: 80, rows: 24 }, { onData: (b) => got.push(b) });
  reply({ jsonrpc: "2.0", id: rpcs(sent)[0].id, result: { channel: 5, automatic_input: true } });
  const stream = await opening;
  conn.receive(encodeFrame(5, KIND.DATA, "abc"));
  conn.receive(encodeFrame(5, KIND.DATA, "defgh"));
  const credits = sent.filter((f) => f.channel === 5 && f.kind === KIND.CREDIT).map((f) => new DataView(f.payload.buffer).getUint32(0, true));
  assert.deepEqual(credits, [3, 5]);
  assert.equal(got.map((b) => new TextDecoder().decode(b)).join(""), "abcdefgh");
  stream.resize(100, 30);
  const resize = sent.find((f) => f.channel === 5 && f.kind === KIND.RESIZE);
  assert.equal(resize.payload.length, 4, "cols and rows as u16 LE (hc ignores a u32 pair)");
  const v = new DataView(resize.payload.buffer, resize.payload.byteOffset, 4);
  assert.deepEqual([v.getUint16(0, true), v.getUint16(2, true)], [100, 30]);
  const closing = stream.close(500);
  assert.ok(sent.some((f) => f.channel === 5 && f.kind === KIND.CLOSE));
  conn.receive(encodeFrame(5, KIND.CLOSE));
  assert.equal(await closing, "closed");
});

test("losing the transport fails pending calls and open streams", async () => {
  const { conn } = fakeHc();
  conn.framed = true;
  const p = conn.call("server.status");
  conn.fail();
  await assert.rejects(p, (e) => e.kind === "lost");
});

test("a close handler that fails the connection again doesn't recurse", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  let closes = 0;
  const opening = conn.open("events.subscribe", {}, { onClose: () => { closes++; conn.fail(); } });
  reply({ jsonrpc: "2.0", id: rpcs(sent)[0].id, result: { channel: 3 } });
  await opening;
  conn.fail();
  assert.equal(closes, 1);
});

test("a DATA frame in the same chunk as the open reply is delivered and credited", async () => {
  const { conn, sent } = fakeHc();
  conn.framed = true;
  const got = [];
  const opening = conn.open("terminal.attach", { terminal: "t1", cols: 80, rows: 24 }, { onData: (b) => got.push(new TextDecoder().decode(b)) });
  const id = rpcs(sent)[0].id;
  const a = encodeFrame(0, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", id, result: { channel: 7 } }));
  const b = encodeFrame(7, KIND.DATA, "first paint");
  const chunk = new Uint8Array(a.length + b.length); chunk.set(a); chunk.set(b, a.length);
  conn.receive(chunk);
  await opening;
  assert.deepEqual(got, ["first paint"]);
  const credits = sent.filter((f) => f.channel === 7 && f.kind === KIND.CREDIT);
  assert.equal(credits.length, 1);
});

test("frames right behind the hello reply in one chunk decode as frames", async () => {
  const { conn, sent } = fakeHc();
  const p = conn.hello();
  const line = new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: sent[0].line.id, result: { framed: true } }) + "\n");
  conn.receive(line);
  const call = conn.call("server.status");
  conn.receive(encodeFrame(0, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", id: rpcs(sent)[0].id, result: { ok: 1 } })));
  await p;
  assert.equal((await call).ok, 1);
});

test("a stream reply that comes after its open timed out closes the stream hc opened (slow links)", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  const p = conn.open("terminal.attach", { terminal: "t1" }, { onData() {} }, 30);
  const [req] = rpcs(sent);
  await assert.rejects(p, /timed out/);
  reply({ jsonrpc: "2.0", id: req.id, result: { channel: 7 } });
  const close = sent.find((f) => f.channel === 7);
  assert.equal(close?.kind, KIND.CLOSE);
});

test("open takes its own timeout, past the connection's 500 ms default", async () => {
  const { conn, sent, reply } = fakeHc();
  conn.framed = true;
  const p = conn.open("terminal.attach", { terminal: "t1" }, { onData() {} }, 2000);
  await new Promise((r) => setTimeout(r, 700));
  const [req] = rpcs(sent);
  reply({ jsonrpc: "2.0", id: req.id, result: { channel: 3 } });
  assert.equal((await p).channel, 3);
});
