import { fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
import { builtinItems, readMenu, type MenuItem } from "@/services/commands";
import { CommandMenu, countOf, useMenuItems } from "./CommandMenu";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const READ = "S|omarchy|Bar%20things|personal\nC|ship|Ship%20it|project\nC|git%3Acommit|Commit|personal\n";
/** A machine whose reader is already kept there and lists READ. */
const connWith = (stdout = READ, code = 0) => ({ call: jest.fn(async (method: string) => (method === "machine.exec" ? { code, stdout: b64(stdout), stderr: "" } : {})) });

describe("the skills and commands menu", () => {
  it("before the machine answers, the harness's own commands are there", () => {
    const items = builtinItems("claude-code");
    expect(items.find((i) => i.text === "/compact")?.description).toMatch(/summariz/);
    expect(builtinItems("codex").some((i) => i.text === "/review")).toBe(true);
    expect(builtinItems(null)).toEqual([]);
  });

  it("reads skills and added commands on the agent's machine, with the reader's --skills and --commands", async () => {
    const conn = connWith();
    const items = (await readMenu(conn, { program: "pi", pid: 42, cwd: "/w" }, "/s.jsonl"))!;
    expect(items.find((i) => i.name === "omarchy")?.text).toBe("/skill:omarchy");
    expect(items.find((i) => i.name === "ship")?.text).toBe("/ship");
    expect(items.some((i) => i.text === "/compact" && i.source === "built-in")).toBe(true);
    const argv = JSON.stringify(conn.call.mock.calls.at(-1));
    expect(argv).toContain("--commands");
    expect(argv).toContain("--skills");
    expect(argv).toContain("/s.jsonl");
  });

  it("a machine that can't be asked gives nothing, so the built-in list stays", async () => {
    expect(await readMenu(connWith("", 1), { program: "codex", pid: 1 })).toBeNull();
  });

  it("the hook starts with the built-ins and adds the machine's", async () => {
    const conn = connWith();
    const { result } = await renderHook(() => useMenuItems("m/7@1", conn, "claude-code", 7, "/w", undefined, true));
    expect(result.current.some((i) => i.text === "/model")).toBe(true);
    await waitFor(() => expect(result.current.some((i) => i.text === "/ship")).toBe(true));
    expect(result.current.some((i) => i.text === "/git:commit")).toBe(true);
  });

  const items: MenuItem[] = [{ name: "omarchy", description: "Bar things", source: "personal", kind: "skill", text: "$omarchy" }, ...builtinItems("codex")];

  it("lists what matches what's typed and puts the chosen one in the box", async () => {
    const onPick = jest.fn();
    const v = await render(<CommandMenu program="codex" items={items} text="/revi" onPick={onPick} />);
    await fireEvent.press(v.getByLabelText("/review"));
    expect(onPick).toHaveBeenCalledWith("/review ");
  });

  it("Codex's $ lists only skills", async () => {
    const v = await render(<CommandMenu program="codex" items={items} text="fix it with $" onPick={jest.fn()} />);
    expect(v.getByLabelText("$omarchy")).toBeTruthy();
    expect(v.queryByLabelText("/review")).toBeNull();
    expect(v.getByText("1 skill")).toBeTruthy();
  });

  it("closes once the word is finished, mid-message slashes, and plain text", async () => {
    for (const text of ["/review ", "look at /etc", "hello", ""]) {
      const v = await render(<CommandMenu program="codex" items={items} text={text} onPick={jest.fn()} />);
      expect(v.queryByTestId("command-menu")).toBeNull();
    }
  });

  it("no harness, no menu", async () => {
    const v = await render(<CommandMenu program={null} items={items} text="/" onPick={jest.fn()} />);
    expect(v.queryByTestId("command-menu")).toBeNull();
  });

  it("counts each kind", () => {
    expect(countOf(items.slice(0, 3))).toBe("1 skill · 2 commands");
    expect(countOf(items.slice(1, 2))).toBe("1 command");
  });
});
