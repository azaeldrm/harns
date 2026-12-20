import { AttachSession, BATCH_MAX_BYTES, BATCH_MS, LIVE_MS, SETTLE_MAX_MS, SETTLE_QUIET_MS, SYNC_MAX_MS } from "./attach";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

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
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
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
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(feed.mock.calls).toEqual([[btoa("new")]]);
    expect(streams[0].close).toHaveBeenCalled();
    s.input("x");
    expect(streams[1].write).toHaveBeenCalled();
    expect(streams[0].write).not.toHaveBeenCalled();
  });
});

describe("AttachSession batching", () => {
  /** An attached session whose first screen has drawn and whose moment of going straight through is over. */
  async function batching() {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    s.setBatching(true);
    await s.open();
    f.push("screen");
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual(["screen"]); // the attach's paint draws at once, without waiting for the batch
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

  it.each([
    ["a resize", (s: AttachSession) => s.resize(90, 20)],
    ["reclaiming", (s: AttachSession) => s.reclaim()],
  ])("after %s, shows what is held, then draws the program's redraw once it pauses", async (_what, act) => {
    const { f, s, fed } = await batching();
    f.push("held");
    act(s);
    expect(fed).toEqual(["held"]);
    f.push("re");
    jest.advanceTimersByTime(SETTLE_QUIET_MS - 1);
    f.push("draw");
    expect(fed).toEqual(["held"]);
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual(["held", "redraw"]);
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
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    jest.advanceTimersByTime(LIVE_MS);
    send(0, "held");
    await s.restarted();
    expect(fed).toEqual(["first", "held"]);
    send(0, "stale");
    send(1, "new");
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual(["first", "held", "new"]);
  });
});

describe("AttachSession first paint", () => {
  async function attached() {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    await s.open();
    return { f, s, fed };
  }

  it("draws the history and screen, arriving in pieces, at once when they pause, then output as it comes", async () => {
    const { f, fed } = await attached();
    for (const piece of ["line 1\n", "line 2\n", "\u001b[H\u001b[2Jscreen"]) { f.push(piece); jest.advanceTimersByTime(SETTLE_QUIET_MS - 1); }
    expect(fed).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(fed).toEqual(["line 1\nline 2\n\u001b[H\u001b[2Jscreen"]);
    f.push("live");
    expect(fed.at(-1)).toBe("live");
    expect(jest.getTimerCount()).toBe(0);
  });
  it("waits for the paint however long the attach takes to start it", async () => {
    const { f, fed } = await attached();
    jest.advanceTimersByTime(SETTLE_MAX_MS * 2);
    f.push("late");
    expect(fed).toEqual([]);
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual(["late"]);
  });
  it("a paint that never pauses is drawn SETTLE_MAX_MS after it began", async () => {
    const { f, fed } = await attached();
    for (let t = 0; t < SETTLE_MAX_MS; t += 100) { f.push("x"); jest.advanceTimersByTime(100); }
    f.push("x");
    expect(fed.join("").length).toBe(SETTLE_MAX_MS / 100 + 1);
  });
  it("typing draws what is held at once", async () => {
    const { f, s, fed } = await attached();
    f.push("screen");
    s.input("a");
    expect(fed).toEqual(["screen"]);
    f.push("a");
    expect(fed).toEqual(["screen", "a"]);
  });
  it("a resize that brings no redraw stops holding after SETTLE_MAX_MS", async () => {
    const { f, s, fed } = await attached();
    f.push("screen");
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    s.resize(90, 20);
    jest.advanceTimersByTime(SETTLE_MAX_MS);
    expect(jest.getTimerCount()).toBe(0);
    f.push("next");
    expect(fed).toEqual(["screen", "next"]);
  });
  it("leaving draws what is held and stops the timer", async () => {
    const { f, s, fed } = await attached();
    f.push("screen");
    await s.close();
    expect(fed).toEqual(["screen"]);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("AttachSession synchronized updates", () => {
  const BSU = "\u001b[?2026h", ESU = "\u001b[?2026l";
  /** Attached, with the first paint drawn: what follows would go straight to the view. */
  async function live() {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    await s.open();
    f.push("screen");
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    fed.length = 0;
    return { f, s, fed };
  }

  it("holds an update to its end however long it takes, then draws it at once", async () => {
    const { f, fed } = await live();
    f.push(`${BSU}\u001b[2J\u001b[3Jline 1\n`);
    for (let i = 2; i < 50; i++) { f.push(`line ${i}\n`); jest.advanceTimersByTime(200); }
    expect(fed).toEqual([]);
    f.push(`prompt${ESU}`);
    expect(fed).toHaveLength(1);
    expect(fed[0].startsWith(BSU) && fed[0].endsWith(ESU)).toBe(true);
    f.push("next");
    expect(fed.at(-1)).toBe("next");
  });
  it("finds a mark split across two chunks", async () => {
    const { f, fed } = await live();
    f.push("\u001b[?20");
    f.push("26hreprint\u001b[?2026");
    expect(fed).toEqual(["\u001b[?20"]);
    f.push("l");
    expect(fed).toEqual(["\u001b[?20", "26hreprint\u001b[?2026l"]);
  });
  it("an update whose end never comes is drawn after SYNC_MAX_MS", async () => {
    const { f, fed } = await live();
    f.push(`${BSU}stuck`);
    jest.advanceTimersByTime(SYNC_MAX_MS);
    expect(fed).toEqual([`${BSU}stuck`]);
    f.push("more");
    expect(fed.at(-1)).toBe("more");
  });
  it("an update that starts during the first paint draws the paint at once, and itself once it's in", async () => {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    await s.open();
    f.push("history\u001b[2J");
    f.push(`screen${BSU}\u001b[3Jre`);
    expect(fed).toEqual(["history\u001b[2Jscreen"]);
    jest.advanceTimersByTime(SETTLE_MAX_MS * 2);
    f.push(`print${ESU}`);
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual(["history\u001b[2Jscreen", `${BSU}\u001b[3Jreprint${ESU}`]);
  });
  it("Antigravity resized on attach: hc's paint shows until its erase, clear and reprint are all in, then they draw at once", async () => {
    const f = fakeConn();
    const fed: string[] = [];
    const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
    await s.open();
    const paint = "\u0018\u001b[!p\u001b[?2026lhistory\r\n\u001b[H\u001b[2Jscreen\u001b[31;3H";
    const erase = `${BSU}\r\u001b[30A\u001b[J? for shortcuts${ESU}`;
    f.push(paint + erase.slice(0, 20));
    expect(fed).toEqual([paint]);
    f.push(erase.slice(20) + "\u001b[2J\u001b[3J\u001b[H");
    for (let i = 0; i < 30; i++) { f.push(i ? `line ${i}\n` : `${BSU}line 0\n`); jest.advanceTimersByTime(200); }
    expect(fed).toEqual([paint]);
    f.push(`prompt${ESU}`);
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toHaveLength(2);
    expect(fed[1].startsWith(erase) && fed[1].endsWith(`prompt${ESU}`)).toBe(true);
  });
  it("an update cut off by a restart doesn't hold the next attach's paint", async () => {
    const { f, s, fed } = await live();
    f.push(`${BSU}part`);
    await s.restarted();
    expect(fed).toEqual([`${BSU}part`]);
    f.push("new screen");
    jest.advanceTimersByTime(SETTLE_QUIET_MS);
    expect(fed).toEqual([`${BSU}part`, "new screen"]);
  });
  it("turning batching off leaves a held update held", async () => {
    const { f, s, fed } = await live();
    f.push(`${BSU}part`);
    s.setBatching(false);
    expect(fed).toEqual([]);
    f.push(ESU);
    expect(fed).toEqual([`${BSU}part${ESU}`]);
  });
  it.each([["one chunk", 1e9], ["a chunk that ends inside the reprint", 100], ["chunks of 7 bytes", 7], ["chunks of 50 bytes", 50]])(
    "Antigravity's clear is never drawn with hc's paint, arriving in %s", async (_what, size) => {
      const f = fakeConn();
      const fed: string[] = [];
      const s = new AttachSession(() => f.conn, "t7", { feed: (b) => fed.push(atob(b)) });
      await s.open();
      const paint = "\u001b[?2026lhistory\r\n\u001b[H\u001b[2Jscreen";
      const redraw = `${BSU}\r\u001b[J? for shortcuts${ESU}\u001b[2J\u001b[3J\u001b[H${BSU}line 0\nline 1\nprompt${ESU}`;
      const all = paint + redraw;
      for (let i = 0; i < all.length; i += size) f.push(all.slice(i, i + size));
      jest.advanceTimersByTime(SETTLE_QUIET_MS);
      expect(fed).toHaveLength(2);
      expect(fed[0].startsWith(paint)).toBe(true);
      expect(BSU.startsWith(fed[0].slice(paint.length))).toBe(true);
      expect(fed.join("")).toBe(all);
    });
  it("typing draws a held update at once", async () => {
    const { f, s, fed } = await live();
    f.push(`${BSU}part`);
    s.input("a");
    expect(fed).toEqual([`${BSU}part`]);
  });
});
