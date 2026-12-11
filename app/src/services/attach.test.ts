import { AttachSession } from "./attach";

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
