import { memoryBacking } from "./backing";
import { Kept } from "./kept";

describe("Kept", () => {
  it("keeps the newest `limit` entries, dropping the oldest", () => {
    const k = new Kept<number>("drafts", 3, memoryBacking());
    ["a", "b", "c", "d"].forEach((id, i) => k.set(id, i));
    expect(Object.keys(k.all())).toEqual(["b", "c", "d"]);
  });
  it("moves an updated entry to newest", () => {
    const k = new Kept<string>("views", 2, memoryBacking());
    k.set("a", "chat"); k.set("b", "chat"); k.set("a", "terminal"); k.set("c", "chat");
    expect(k.all()).toEqual({ a: "terminal", c: "chat" });
  });
  it("forgets an entry set to null", () => {
    const k = new Kept<string>("drafts", 5, memoryBacking());
    k.set("a", "hi"); k.set("a", null);
    expect(k.get("a")).toBeUndefined();
  });
  it("expires entries past maxAge (past.links keeps 30 days)", () => {
    let now = 0;
    const day = 86_400_000;
    const k = new Kept<string>("past.links", 1000, memoryBacking(), 30 * day, () => now);
    k.set("old", "p1");
    now = 31 * day;
    k.set("new", "p2");
    expect(k.all()).toEqual({ new: "p2" });
  });
  it("survives a corrupted value", () => {
    const b = memoryBacking(); b.set("x", "{not json");
    expect(new Kept("x", 3, b).all()).toEqual({});
  });
});
