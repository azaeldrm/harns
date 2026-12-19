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
      if (msg.method === "events.subscribe") reply({ jsonrpc: "2.0", id: msg.id, result: { channel: 3, seq: 1, terminals: [{ address: "t1", created_ms: 1, state: "live" }, { address: "hilltop/t9", created_ms: 2 }] } });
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
    pushRaw: (text: string) => events!.onData(encodeFrame(3, KIND.DATA, text)),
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

  it("resumes a link that was paused, but leaves one that is up or retrying alone", async () => {
    const hc = fakeHc();
    const states: string[] = [];
    const svc = new MachineService(hc.open, { onState: (s) => states.push(s), onTerminals: () => {} });
    svc.start();
    await settle();
    svc.resume();
    hc.drop();
    svc.resume();
    expect(svc.failures).toBe(1);
    expect(hc.opened).toHaveLength(1);
    svc.pause();
    expect(states.at(-1)).toBe("offline");
    expect(svc.failures).toBe(0);
    svc.resume();
    await settle();
    expect(states.at(-1)).toBe("connected");
    expect(hc.opened).toHaveLength(2);
    svc.stop();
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

  it("hc's missed notice replaces the terminals with its fresh snapshot", async () => {
    const hc = fakeHc();
    let terms: Record<string, any> = {};
    const svc = new MachineService(hc.open, { onState: () => {}, onTerminals: (t) => { terms = t.terminals; } });
    svc.start();
    await settle();
    hc.pushRaw(JSON.stringify({ jsonrpc: "2.0", method: "missed", params: { seq: 9, terminals: [{ address: "t5", created_ms: 5, state: "live" }] } }) + "\n");
    expect(Object.keys(terms)).toEqual(["t5"]);
    hc.push({ type: "title", terminal: "t5", seq: 8, data: { title: "older than the snapshot" } });
    expect(terms.t5.title).toBeUndefined();
  });

  it("a missed notice in the same chunk as the subscribe reply keeps its newer snapshot (and the events after it)", async () => {
    const hc = fakeHc();
    let terms: Record<string, any> = {};
    const real = hc.open;
    // hc answers events.subscribe and, in the same chunk, says it dropped events: its snapshot is newer than the reply's
    const open: OpenTransport = async (e) => real({ ...e, onData: (bytes: Uint8Array) => {
      e.onData(bytes);
    } });
    const svc = new MachineService(async (e) => {
      const t = await open(e);
      return { ...t, write(bytes: Uint8Array) {
        const text = new TextDecoder().decode(bytes.subarray(bytes[0] === 0x7b ? 0 : 0));
        if (text.includes("events.subscribe")) {
          const id = JSON.parse(text.slice(text.indexOf("{"))).id;
          const reply = encodeFrame(0, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", id, result: { channel: 3, seq: 1, terminals: [{ address: "t1", created_ms: 1, state: "live" }] } }));
          const missed = encodeFrame(3, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", method: "missed", params: { seq: 9, terminals: [{ address: "t5", created_ms: 5, state: "live" }] } }) + "\n");
          const after = encodeFrame(3, KIND.DATA, JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "title", terminal: "t5", seq: 10, data: { title: "after it" } } }) + "\n");
          const all = new Uint8Array(reply.length + missed.length + after.length);
          all.set(reply, 0); all.set(missed, reply.length); all.set(after, reply.length + missed.length);
          queueMicrotask(() => e.onData(all));
          return;
        }
        t.write(bytes);
      } };
    }, { onState: () => {}, onTerminals: (st) => { terms = st.terminals; } });
    svc.start();
    await settle();
    expect(Object.keys(terms)).toEqual(["t5"]);
    expect(terms.t5.title).toBe("after it");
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
    jest.runAllTicks();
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
    jest.runAllTicks();
    svc.background(); // AppState → background: LinkManager schedules the close first
    svc.setWatched(true); // then the watcher starts and holds the link
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS * 3);
    expect(states).not.toContain("offline");
    svc.setWatched(false, true); // the watch ends while still in the background: the usual minute, then closed
    jest.advanceTimersByTime(BACKGROUND_CLOSE_MS);
    expect(states.at(-1)).toBe("offline");
    jest.useRealTimers();
  });

  describe("review fixes (R4)", () => {
    it("a lost link closes its transport", async () => {
      const hc = fakeHc();
      let closed = 0;
      const open: OpenTransport = async (e) => { const t = await hc.open(e); return { ...t, close: () => { closed++; } }; };
      const clock = { setTimeout: () => 0 as any, clearTimeout: () => {} };
      const svc = new MachineService(open, { onState: () => {}, onTerminals: () => {} }, clock);
      svc.start();
      await settle();
      hc.drop("network");
      expect(closed).toBe(1);
    });

    it("foregrounding while an attempt is opening doesn't start a second one", async () => {
      const releases: Array<() => void> = [];
      const hc = fakeHc();
      const open: OpenTransport = async (e) => { await new Promise<void>((r) => { releases.push(r); }); return hc.open(e); };
      const svc = new MachineService(open, { onState: () => {}, onTerminals: () => {} });
      svc.start();
      svc.foreground();
      svc.foreground();
      releases.forEach((r) => r());
      await settle();
      expect(releases.length).toBe(1);
      svc.stop();
    });

    it("an attempt that outlives stop() closes what it opened and doesn't connect", async () => {
      let release: () => void = () => {};
      const hc = fakeHc();
      let closed = 0;
      const open: OpenTransport = async (e) => { await new Promise<void>((r) => { release = r; }); const t = await hc.open(e); return { ...t, close: () => { closed++; } }; };
      const states: string[] = [];
      const svc = new MachineService(open, { onState: (s) => states.push(s), onTerminals: () => {} });
      svc.start();
      svc.stop();
      release();
      await settle();
      expect(closed).toBe(1);
      expect(states).not.toContain("connected");
    });

    it("a half event line from a lost link doesn't prefix the next link's events, and a bad line is dropped", async () => {
      const hc = fakeHc();
      let terms: Record<string, any> = {};
      const clock = { setTimeout: (fn: () => void) => setTimeout(fn, 0), clearTimeout: (t: any) => clearTimeout(t) };
      const svc = new MachineService(hc.open, { onState: () => {}, onTerminals: (t) => { terms = t.terminals; } }, clock);
      svc.start();
      await settle();
      // a cut-off line, then the link drops
      hc.pushRaw('{"jsonrpc":"2.0","method":"ev');
      hc.drop("network");
      await settle();
      expect(() => hc.pushRaw("not json\n")).not.toThrow();
      hc.push({ type: "created", terminal: "t2", seq: 2, data: { address: "t2", created_ms: 3 } });
      expect(Object.keys(terms).sort()).toEqual(["t1", "t2"]);
      svc.stop();
    });
  });
});
