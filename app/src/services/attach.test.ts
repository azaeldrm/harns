import { AttachSession, BATCH_MAX_BYTES, BATCH_MS, LIVE_MS } from "./attach";

function fakeConn() {
  const calls: any[] = [];
  let handlers: any;
  const stream = { write: jest.fn(), resize: jest.fn(), close: jest.fn(async () => "closed") };
  return {
    calls, stream, push: (s: string) => handlers.onData(new TextEncoder().encode(s)),
    conn: { open: jest.fn(async (method: string, params: object, h: object) => { calls.push({ method, params }); handlers = h; return stream; }) },
  };
}

describe("AttachSession", () => {
  it("attaches with the view's size, history and resize notifications", async () => {
    const f = fakeConn();
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() });
    s.resize(100, 30);
    await s.open();
    expect(f.calls[0]).toEqual({ method: "terminal.attach", params: expect.objectContaining({ terminal: "t7", cols: 100, rows: 30, history: 1000, resize_notifications: true, resumed: false }) });
  });
  it("feeds incoming bytes to the view as Base64", async () => {
    const f = fakeConn();
    const feed = jest.fn();
    const s = new AttachSession(() => f.conn, "t7", { feed });
    await s.open();
    f.push("hi");
    expect(feed).toHaveBeenCalledWith(btoa("hi"));
  });
  it("input goes out as DATA, size as RESIZE, and leaving sends CLOSE (AC 19)", async () => {
    const f = fakeConn();
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() });
    await s.open();
    s.input("ls\r");
    s.resize(90, 20);
    await s.close();
    expect(new TextDecoder().decode(f.stream.write.mock.calls[0][0])).toBe("ls\r");
    expect(f.stream.resize).toHaveBeenCalledWith(90, 20);
    expect(f.stream.close).toHaveBeenCalled();
  });
  it("reclaim sends the last measured size again as RESIZE, and nothing once closed", async () => {
    const f = fakeConn();
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() });
    s.reclaim(); // not attached yet: nothing to send it on
    await s.open();
    s.resize(61, 33);
    f.stream.resize.mockClear();
    s.reclaim();
    expect(f.stream.resize.mock.calls).toEqual([[61, 33]]);
    await s.close();
    s.reclaim();
    expect(f.stream.resize).toHaveBeenCalledTimes(1);
  });
  it("after a restart it attaches again with resumed", async () => {
    const f = fakeConn();
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() });
    await s.open();
    await s.restarted();
    expect(f.calls[1].params).toMatchObject({ resumed: true });
  });
  it("a size measured while attaching is sent once the stream is open", async () => {
    const f = fakeConn();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = { open: jest.fn(async (m: string, p: object, h: object) => { await gate; return f.conn.open(m, p, h); }) };
    const s = new AttachSession(() => slow, "t7", { feed: jest.fn() });
    const opening = s.open();
    s.resize(120, 40);
    release();
    await opening;
    expect(f.calls[0].params).toMatchObject({ cols: 80, rows: 24 });
    expect(f.stream.resize).toHaveBeenCalledWith(120, 40);
  });
  it("leaving while the attach is on its way closes the stream it opened (R5)", async () => {
    const f = fakeConn();
    let reply: (v: any) => void = () => {};
    f.conn.open.mockImplementationOnce(() => new Promise((r) => { reply = r; }));
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() });
    const opening = s.open();
    await s.close();
    reply(f.stream);
    await opening;
    expect(f.stream.close).toHaveBeenCalled();
    s.input("x");
    expect(f.stream.write).not.toHaveBeenCalled();
  });
  it("a reconnect attaches with the last measured size, not 80x24 (R5)", async () => {
    const f = fakeConn();
    const s = new AttachSession(() => f.conn, "t7", { feed: jest.fn() }, undefined, { cols: 61, rows: 33 });
    await s.open();
    expect(f.calls[0].params).toMatchObject({ cols: 61, rows: 33 });
  });
  it("a second attach while the first is on its way wins: the first's stream is closed and never draws", async () => {
    const feed = jest.fn();
    const streams: any[] = [], handlers: any[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const conn = { open: jest.fn(async (_m: string, _p: object, h: object) => {
      const n = streams.length;
      const stream = { write: jest.fn(), resize: jest.fn(), close: jest.fn(async () => "closed") };
      streams.push(stream); handlers.push(h);
      if (n === 0) await gate;
      return stream;
    }) };
    const s = new AttachSession(() => conn, "t7", { feed });
    const first = s.open();
    await s.restarted();
    handlers[0].onData(new TextEncoder().encode("old"));
    handlers[1].onData(new TextEncoder().encode("new"));
    release();
    await first;
    expect(feed.mock.calls).toEqual([[btoa("new")]]);
    expect(streams[0].close).toHaveBeenCalled();
    s.input("x");
    expect(streams[1].write).toHaveBeenCalled();
    expect(streams[0].write).not.toHaveBeenCalled();
  });
});

describe("AttachSession batching", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** An attached session whose first screen has drawn and whose moment of going straight through is over. */
  async function batching() {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    s.setBatching(true);
    await s.open();
    f.push("screen");
    expect(fed).toEqual(["screen"]); // the attach's first output draws at once
    jest.advanceTimersByTime(LIVE_MS);
    fed.length = 0;
    return { f, s, fed };
  }

  it("gives the view the output once a second, joined", async () => {
    const { f, fed } = await batching();
    f.push("a");
    jest.advanceTimersByTime(BATCH_MS - 1);
    f.push("b");
    expect(fed).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(fed).toEqual(["ab"]);
    f.push("c");
    jest.advanceTimersByTime(BATCH_MS);
    expect(fed).toEqual(["ab", "c"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    ["typing", (s: AttachSession) => s.input("x")],
    ["a key sequence", (s: AttachSession) => s.input("\u001b[A")],
    ["a resize", (s: AttachSession) => s.resize(90, 20)],
    ["reclaiming", (s: AttachSession) => s.reclaim()],
  ])("after %s, shows what is held and passes output straight through for a moment", async (_what, act) => {
    const { f, s, fed } = await batching();
    f.push("held");
    act(s);
    expect(fed).toEqual(["held"]);
    f.push("echo");
    expect(fed).toEqual(["held", "echo"]);
    jest.advanceTimersByTime(LIVE_MS);
    f.push("later");
    expect(fed).toEqual(["held", "echo"]);
  });

  it.each(["\u001b[12;5R", "\u001b[?64;1;2c", "\u001b[>41;320;0c", "\u001b[0n", "\u001b[?2026;2$y", "\u001b]11;rgb:0000/0000/0000\u0007"])(
    "the emulator's own reply %j is sent without ending the batching", async (reply) => {
      const { f, s, fed } = await batching();
      s.input(reply);
      f.push("a");
      expect(fed).toEqual([]);
      expect(f.stream.write).toHaveBeenCalledTimes(1);
    });

  it("flushes at once when the held output reaches the cap", async () => {
    const { f, fed } = await batching();
    f.push("a".repeat(BATCH_MAX_BYTES - 1));
    expect(fed).toEqual([]);
    f.push("b");
    expect(fed.map((x) => x.length)).toEqual([BATCH_MAX_BYTES]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("switching off shows what is held and then feeds as it comes", async () => {
    const { f, s, fed } = await batching();
    f.push("a");
    s.setBatching(false);
    f.push("b");
    expect(fed).toEqual(["a", "b"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("leaving shows what is held, and holds nothing that comes after", async () => {
    const { f, s, fed } = await batching();
    f.push("a");
    await s.close();
    f.push("b");
    expect(fed).toEqual(["a"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("attaching again shows the old stream's output before the new one's, and never the old one's after", async () => {
    const handlers: any[] = [];
    const stream = { write: jest.fn(), resize: jest.fn(), close: jest.fn(async () => "closed") };
    const conn = { open: jest.fn(async (_m: string, _p: object, h: object) => { handlers.push(h); return stream; }) };
    const fed: string[] = [];
    const s = new AttachSession(() => conn, "t7", { feed: (b) => fed.push(atob(b)) });
    s.setBatching(true);
    await s.open();
    const send = (n: number, text: string) => handlers[n].onData(new TextEncoder().encode(text));
    send(0, "first");
    jest.advanceTimersByTime(LIVE_MS);
    send(0, "held");
    await s.restarted();
    expect(fed).toEqual(["first", "held"]);
    send(0, "stale");
    send(1, "new");
    expect(fed).toEqual(["first", "held", "new"]);
  });
});
