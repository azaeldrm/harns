import { KIND, encodeFrame, frameDecoder } from "@harns/core/hc/frames.js";
import { BACKGROUND_CLOSE_MS, BACKOFF_S, MachineService } from "./machine-service";
import type { OpenTransport, TransportEvents } from "./transport";

/** A fake hc behind a transport: answers hello and events.subscribe; the test can drop the link or push events. */
function fakeHc(features = ["framed", "attach", "events", "status"]) {
  let events: TransportEvents | null = null;
  const opened: number[] = [];
  const open: OpenTransport = async (e) => {
    events = e;
    opened.push(Date.now());
    // replies go to this connection's own sink, never to a later reconnect's
    const reply = (obj: object) => e.onData(encodeFrame(0, KIND.DATA, JSON.stringify(obj)));
    const decode = frameDecoder((f: { channel: number; kind: number; payload: Uint8Array }) => {
      if (f.channel !== 0 || f.kind !== KIND.DATA) return; // only JSON-RPC; CREDIT etc. aren't for the fake
      const msg = JSON.parse(new TextDecoder().decode(f.payload));
      if (msg.method === "events.subscribe") reply({ jsonrpc: "2.0", id: msg.id, result: { channel: 3, seq: 1, terminals: [{ address: "t1", created_ms: 1, state: "live" }, { address: "homelab/t9", created_ms: 2 }] } });
    });
    return {
      write(bytes: Uint8Array) {
        if (bytes[0] === 0x7b) {
          const hello = JSON.parse(new TextDecoder().decode(bytes));
          queueMicrotask(() => e.onData(new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: hello.id, result: { generation: 1, version: "0.1.18", framed: true, features, core: { id: "core-1" }, methods: [] } }) + "\n")));
        } else decode(bytes);
      },
      close() {},
    };
  };
  return {
    open, opened,
    drop: (reason = "network") => events!.onClosed(reason),
    push: (event: object) => events!.onData(encodeFrame(3, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", method: "event", params: event }) + "\n")),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 6; i++) await flush(); }

describe("MachineService", () => {
  it("connects: hello, then the snapshot without the core's remote machines", async () => {
    const hc = fakeHc();
    const states: string[] = [];
    let terms: Record<string, unknown> = {};
    const svc = new MachineService(hc.open, { onState: (s) => states.push(s), onTerminals: (t) => { terms = t.terminals; } });
    svc.start();
    await settle();
    expect(states).toEqual(["connecting", "connected"]);
    expect(Object.keys(terms)).toEqual(["t1"]);
  });

  it("applies pushed events to the terminals", async () => {
    const hc = fakeHc();
    let terms: Record<string, any> = {};
    const svc = new MachineService(hc.open, { onState: () => {}, onTerminals: (t) => { terms = t.terminals; } });
    svc.start();
    await settle();
    hc.push({ type: "created", terminal: "t2", seq: 2, data: { address: "t2", created_ms: 3 } });
    expect(Object.keys(terms).sort()).toEqual(["t1", "t2"]);
  });

  it("reconnects after a loss with backoff 1, 2, 5, 10, 30, 30 s", async () => {
    const hc = fakeHc();
    const waits: number[] = [];
    const clock = { setTimeout: (fn: () => void, ms: number) => { waits.push(ms / 1000); return setTimeout(fn, 0); }, clearTimeout: (t: any) => clearTimeout(t) };
    // every reconnect fails at once: the transport opens, then drops before hello settles
    let n = 0;
    const flaky: OpenTransport = async (e) => { n++; const t = await hc.open(e); queueMicrotask(() => e.onClosed("network")); return t; };
    const svc = new MachineService(flaky, { onState: () => {}, onTerminals: () => {} }, clock);
    svc.start();
    for (let i = 0; i < 40 && waits.length < 6; i++) await flush();
    svc.stop();
    expect(waits.slice(0, 6)).toEqual([...BACKOFF_S, 30]);
    expect(n).toBeGreaterThanOrEqual(6);
  });

  it("an hc without the needed features is incompatible, and isn't retried", async () => {
    const hc = fakeHc(["framed"]);
    const states: string[] = [];
    const svc = new MachineService(hc.open, { onState: (s) => states.push(s), onTerminals: () => {} });
    svc.start();
    await settle();
    expect(states.at(-1)).toBe("incompatible");
    expect(hc.opened).toHaveLength(1);
  });

  it("closes a minute after going to the background, unless the watcher holds it", async () => {
    jest.useFakeTimers();
    const hc = fakeHc();
    const states: string[] = [];
    const svc = new MachineService(hc.open, { onState: (s) => states.push(s), onTerminals: () => {} });
    svc.start();
    await jest.runAllTicks();
    svc.background();
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS);
    expect(states.at(-1)).toBe("offline");
    const held = new MachineService(hc.open, { onState: (s) => states.push(`held:${s}`), onTerminals: () => {} });
    held.setWatched(true);
    held.start();
    held.background();
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS * 2);
    expect(states.filter((s) => s === "held:offline")).toHaveLength(0);
    jest.useRealTimers();
  });

  it("the watcher taking the link just after the app went to the background cancels the minute's close (run 10)", async () => {
    jest.useFakeTimers();
    const hc = fakeHc();
    const states: string[] = [];
    const svc = new MachineService(hc.open, { onState: (s) => states.push(s), onTerminals: () => {} });
    svc.start();
    await jest.runAllTicks();
    svc.background(); // AppState → background: LinkManager schedules the close first
    svc.setWatched(true); // then the watcher starts and holds the link
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS * 3);
    expect(states).not.toContain("offline");
    svc.setWatched(false, true); // the watch ends while still in the background: the usual minute, then closed
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS);
    expect(states.at(-1)).toBe("offline");
    jest.useRealTimers();
  });
});
