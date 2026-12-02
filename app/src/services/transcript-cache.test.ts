import { applyRead, blankSession, parseReader } from "@harns/core/model/chat/session.js";
import { migrate } from "@/storage/db";
import { nodeDriver } from "@/testing/node-sqlite";
import { KEEP_ENTRIES, evictStale, loadCached, saveRead } from "./transcript-cache";

const enc = (s: string) => encodeURIComponent(s);
const read = (lines: string[]) => parseReader(lines.join("\n") + "\n");

describe("transcript cache", () => {
  const fresh = () => { const db = nodeDriver(); migrate(db); return db; };

  it("appends each read's new entries without duplicating any (AC 14)", () => {
    const db = fresh();
    saveRead(db, "m", "t1@1", read([`PATH|${enc("/x.jsonl")}`, "OFFSET|100", `M|user|final|${enc("hi")}`, `M|assistant|final|${enc("hello")}`]));
    saveRead(db, "m", "t1@1", read(["OFFSET|180", `M|user|final|${enc("again")}`]));
    const c = loadCached(db, "m", "t1@1")!;
    expect(c.offset).toBe(180);
    expect(c.entries.map((e: any) => e.text)).toEqual(["hi", "hello", "again"]);
  });

  it("a RESET replaces the cached entries (AC 15)", () => {
    const db = fresh();
    saveRead(db, "m", "k", read([`PATH|${enc("/a.jsonl")}`, `M|user|final|${enc("old")}`]));
    saveRead(db, "m", "k", read(["RESET", `M|user|final|${enc("new")}`]));
    expect(loadCached(db, "m", "k")!.entries.map((e: any) => e.text)).toEqual(["new"]);
  });

  it("a new log path replaces them too", () => {
    const db = fresh();
    saveRead(db, "m", "k", read([`PATH|${enc("/a.jsonl")}`, `M|user|final|${enc("a")}`]));
    saveRead(db, "m", "k", read([`PATH|${enc("/b.jsonl")}`, `M|user|final|${enc("b")}`]));
    const c = loadCached(db, "m", "k")!;
    expect(c.path).toBe("/b.jsonl");
    expect(c.entries.map((e: any) => e.text)).toEqual(["b"]);
  });

  it(`keeps only the newest ${KEEP_ENTRIES} entries`, () => {
    const db = fresh();
    const lines = Array.from({ length: KEEP_ENTRIES + 50 }, (_, i) => `M|user|final|${enc("m" + i)}`);
    saveRead(db, "m", "k", read([`PATH|${enc("/a")}`, ...lines]));
    const c = loadCached(db, "m", "k")!;
    expect(c.entries).toHaveLength(KEEP_ENTRIES);
    expect((c.entries[0] as any).text).toBe("m50");
  });

  it("replaying the cache through applyRead rebuilds the same rows as the live reads", () => {
    const db = fresh();
    const r1 = read([`PATH|${enc("/a")}`, `M|user|final|${enc("q")}`, `C|c1|${enc(JSON.stringify({ k: "shell", t: "ls" }))}`, `O|c1|${enc("a b")}`, `M|assistant|final|${enc("done")}`]);
    const live = blankSession();
    applyRead(live, r1);
    saveRead(db, "m", "k", r1);
    const c = loadCached(db, "m", "k")!;
    const replay = blankSession(c.path, c.hint);
    applyRead(replay, { ...read([]), reset: true, path: c.path, added: c.entries } as never);
    expect(replay.messages.length).toBe(live.messages.length);
  });

  it("evicts sessions not opened in 14 days", () => {
    const db = fresh();
    const day = 86_400_000;
    saveRead(db, "m", "old", read([`PATH|${enc("/a")}`, `M|user|final|${enc("x")}`]), 0);
    saveRead(db, "m", "new", read([`PATH|${enc("/b")}`, `M|user|final|${enc("y")}`]), 20 * day);
    evictStale(db, 14, 20 * day);
    expect(loadCached(db, "m", "old")).toBeNull();
    expect(loadCached(db, "m", "new")).not.toBeNull();
  });
});
