import { listRows, replyRows } from "./list-rows";

const user = (text: string) => ({ kind: "message", role: "user", text });
const call = (d: string, o?: string) => ({ k: "shell", t: "Bash", d, o });
const ids = (rows: any[]) => listRows(rows).map((r) => r.id);

describe("the conversation's rows in the list", () => {
  it("a run of steps keeps its id as steps and their output arrive, while its key says it changed", () => {
    const before = [user("go"), { kind: "tools", calls: [call("ls")] }];
    const after = [user("go"), { kind: "tools", calls: [call("ls", "a\nb"), call("npm test")] }];
    expect(ids(after)).toEqual(ids(before));
    expect(listRows(after)[1].key).not.toBe(listRows(before)[1].key);
  });
  it("a message keeps its id when the log has it, and every row's id when one is added", () => {
    const old = [user("go"), { kind: "message", role: "assistant", text: "Done" }, { kind: "stats", text: "", secs: 3, out: 9, tps: 2 }];
    const sent = ids([...old, { ...user("go"), pending: true, state: "sending" }]);
    expect(ids([...old, user("go")])).toEqual(sent);
    expect(sent.slice(0, 3)).toEqual(ids(old));
  });
  it("ids are unique: the same message, command or turn twice", () => {
    const turn = () => [user("go"), { kind: "tools", calls: [call("ls")] }, { kind: "stats", text: "", secs: 1, out: 1, tps: 1 }];
    const all = ids([...turn(), ...turn()]);
    expect(new Set(all).size).toBe(all.length);
  });
  it("each reply gets one line, with its text and the turn's numbers; the person's messages none", () => {
    const done = { kind: "message", role: "assistant", text: "Done" };
    const rows = [user("go"), done, { kind: "stats", text: "", secs: 3, out: 9, tps: 2 }, user("more"), done];
    expect(replyRows(rows, false).map((r) => r.kind)).toEqual(["message", "message", "copy", "message", "message", "copy"]);
    expect(replyRows(rows, false)[2]).toEqual({ kind: "copy", text: "Done", stats: { secs: 3, out: 9, tps: 2 } });
    // the reply being written has none yet
    expect(replyRows(rows, true).map((r) => r.kind)).toEqual(["message", "message", "copy", "message", "message"]);
  });
  it("a reply line's key covers each of its numbers, so its row is redrawn when one changes", () => {
    const key = (stats: object) => listRows(replyRows([{ kind: "message", role: "assistant", text: "Done" }, { kind: "stats", text: "", ...stats }], false))[1].key;
    const base = { secs: 8, out: 5, tps: 1 };
    expect(key({ ...base })).toBe(key(base));
    for (const change of [{ secs: 9 }, { out: 6 }, { tps: 2 }]) expect(key({ ...base, ...change })).not.toBe(key(base));
  });
});
