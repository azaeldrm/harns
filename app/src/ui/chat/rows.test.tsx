import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { applyRead, blankSession, parseReader } from "@harns/core/model/chat/session.js";
import { workState } from "@harns/core/model/orb-states.js";
import { ThemeProvider } from "../theme";
import { listRows, replyRows } from "./list-rows";
import { ChatProgram, Row, StatusLine, duration, linkedFiles, markdownParser } from "./rows";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
const reply = (secs: number, key = "r") => ({ kind: "copy", key, text: "Done", stats: { secs, out: 5, tps: 1 } });
const enc = encodeURIComponent;

describe("chat rows", () => {
  const session = () => {
    const s = blankSession();
    applyRead(s, parseReader([
      `PATH|${enc("/x.jsonl")}`,
      `S|${enc(JSON.stringify({ at: 1, p: 1 }))}`,
      `M|user|final|${enc("What does the elevation chart draw?")}`,
      `C|c1|${enc(JSON.stringify({ k: "shell", t: "Bash", d: "rg elevationChart" }))}`,
      `O|c1|${enc("web/main.js:12")}`,
      `M|assistant|final|${enc("It draws a sparkline in `web/main.js`. See [notes](<docs/elevation.md>).")}`,
      `S|${enc(JSON.stringify({ at: 18, id: "r1", out: 528 }))}`,
    ].join("\n") + "\n"));
    return listRows(replyRows(s.messages, false));
  };

  it("renders every row kind the session model makes", async () => {
    const rows = session();
    expect(rows.map((r: any) => r.kind)).toEqual(["message", "tools", "message", "copy"]);
    for (const r of rows) await render(<Row row={r} />);
  });
  it("the agent's reply can be selected and copied: its paragraphs, headings, lists and code blocks", async () => {
    const reply = { kind: "message", role: "assistant", key: "a1", text: "# Plan\n\nRun **this** first.\n\n- one item\n\n```\nnpm test\n```" };
    const view = await render(<Row row={reply} />);
    const selectable: string[] = [];
    const walk = (n: any): string => typeof n === "string" ? n : (n?.children ?? []).map(walk).join("");
    const visit = (n: any) => { if (!n || typeof n === "string") return; if (n.props?.selectable) selectable.push(walk(n)); (n.children ?? []).forEach(visit); };
    visit(view.toJSON());
    expect(selectable).toEqual(expect.arrayContaining(["Plan", "Run this first.", "one item", "npm test"]));
  });
  it("file:// links, as Antigravity writes them, show their label and open in Files, in prose and in tables", async () => {
    const onFile = jest.fn();
    const text = "Updated [ops.rs](file:///srv/work/orbit/crates/ops.rs) & main.rs.\n\n| Change | Where |\n|---|---|\n| Q4 | [vk_q4_gemv.comp](file:///srv/work/orbit/shaders/vk_q4_gemv.comp) |";
    const view = await render(<Row row={{ kind: "message", role: "assistant", key: "f1", text }} onFile={onFile} />);
    expect(view.queryByText(/file:\/\//)).toBeNull();
    await fireEvent.press(view.getAllByText("ops.rs")[0]);
    await fireEvent.press(view.getAllByText("vk_q4_gemv.comp")[0]);
    expect(onFile.mock.calls).toEqual([["/srv/work/orbit/crates/ops.rs"], ["/srv/work/orbit/shaders/vk_q4_gemv.comp"]]);
  });
  it("only http(s) addresses are linked bare: a file name like main.rs or README.md isn't a website", () => {
    const html = markdownParser.render("main.rs, README.md and https://x.dev/a [no](javascript:alert(1))");
    expect(html.match(/href="[^"]*"/g)).toEqual(['href="https://x.dev/a"']);
  });
  it("the user's message shows as their bubble", async () => {
    const view = await render(<Row row={session()[0]} />);
    expect(view.getByText("What does the elevation chart draw?")).toBeTruthy();
  });
  it("a group of steps reads as one line", async () => {
    const view = await render(<Row row={session()[1]} />);
    expect(view.getByLabelText("Ran 1 command")).toBeTruthy();
  });
  it("a long thought on the phone opens whole instead of stopping at eight lines", async () => {
    const thought = Array.from({ length: 90 }, (_, i) => `thought${i}`).join(" ");
    const view = await render(<Row row={{ kind: "tools", key: "t1", calls: [{ k: "think", o: thought }] }} />);
    await fireEvent.press(view.getByLabelText("Thought process"));
    expect(view.getByText("Thought")).toBeTruthy();
    expect(view.queryByText(thought)).toBeNull();
    await fireEvent.press(view.getByLabelText("Show all"));
    expect(view.getByText(thought)).toBeTruthy();
    expect(view.getByLabelText("Show less")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Show less"));
    expect(view.queryByText(thought)).toBeNull();
  });
  it("Perplexity's recorded thoughts are labelled summaries on the phone", async () => {
    const view = await render(
      <ChatProgram.Provider value="perplexity">
        <Row row={{ kind: "tools", key: "p1", calls: [{ k: "think", o: "truncated thought summary" }] }} />
      </ChatProgram.Provider>,
    );
    expect(view.getByLabelText("Thought summaries")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Thought summaries"));
    expect(view.getByText("Thought summary")).toBeTruthy();
    expect(view.getByText("truncated thought summary")).toBeTruthy();
  });
  it("the turn's numbers show under the reply", async () => {
    const view = await render(<Row row={session()[3]} />);
    expect(view.getByText(/528 tokens/)).toBeTruthy();
  });
  it("each number has its icon, as on the desktop: time, tokens, speed", async () => {
    const view = await render(<Row row={{ kind: "copy", key: "s", text: "Done", stats: { secs: 185, out: 80341, tps: 42.4 } }} />);
    expect(view.getByText("3m 05s")).toBeTruthy();
    expect(view.getByText("80k tokens")).toBeTruthy();
    expect(view.getByText("42tk/s")).toBeTruthy();
    for (const icon of ["clock", "coins", "circle-gauge"]) expect(view.getByLabelText(`icon ${icon}`)).toBeTruthy();
  });
  it("durations read as the desktop's", () => {
    expect([8, 42, 185, 3720].map(duration)).toEqual(["8s", "42s", "3m 05s", "1h 02m"]);
  });
  it("picks the chips as the desktop does: the files a reply links to, each once, plus image paths", () => {
    expect(linkedFiles("Edited `web/main.js` and [the notes](<docs/elevation.md:12>), [again](docs/elevation.md), [site](https://x.y), not `foo`."))
      .toEqual([{ name: "elevation.md", path: "docs/elevation.md" }]);
    expect(linkedFiles("Here's the grid: `/tmp/claude-1000/s/1/authors-grid2.png` and ![shot](docs/shot.webp)."))
      .toEqual([
        { name: "authors-grid2.png", path: "/tmp/claude-1000/s/1/authors-grid2.png", image: true },
        { name: "shot.webp", path: "docs/shot.webp", image: true },
      ]);
    expect(linkedFiles("[a](/srv/a.md) [b](/srv/b.md:3-9) [c](../c.md) [d](d.md) [e](e.md)").map((f) => f.path)).toEqual(["/srv/a.md", "/srv/b.md", "../c.md", "d.md"]);
  });
  it("a message sent from here shows at once, with a mark beside it and where it is on the line below the conversation", async () => {
    for (const [state, text] of [["sending", "Sending…"], ["sent", "Waiting for the agent to take it"], ["unconfirmed", "No confirmation yet: check before sending again"]]) {
      const view = await render(<><Row row={{ kind: "message", role: "user", text: "Fix the tests", pending: true, state, key: `p-${state}` }} /><StatusLine pending={state} /></>);
      expect(view.getByText("Fix the tests")).toBeTruthy();
      expect(view.getByText(text)).toBeTruthy();
      // the mark takes no room, so nothing moves when the log has the message and it goes
      expect(StyleSheet.flatten(view.getByTestId(`pending-${state}`).props.style).position).toBe("absolute");
    }
  });
  it("the working line's mark is the desktop's: the agent's orb in Monochrome, else the spark; sending keeps its spinner", async () => {
    const line = (name: "mono" | "harns") => render(<ThemeProvider name={name}><StatusLine activity="Checking…" program="claude-code" place="m1/t7" /></ThemeProvider>);
    const mono = await line("mono");
    // the tree's own orb for this session
    expect(mono.getByLabelText(`orb ${workState("m1/t7")}`)).toBeTruthy();
    expect(mono.queryByTestId("spark")).toBeNull();
    jest.useFakeTimers();
    const harns = await line("harns");
    expect(harns.queryByLabelText(/^orb /)).toBeNull();
    expect(harns.getByTestId("spark")).toHaveTextContent("·");
    await act(() => jest.advanceTimersByTime(120));
    expect(harns.getByTestId("spark")).toHaveTextContent("✢");
    jest.useRealTimers();
    const sending = await render(<ThemeProvider name="mono"><StatusLine pending="sending" program="claude-code" place="m1/t7" /></ThemeProvider>);
    expect(sending.getByLabelText("working")).toBeTruthy();
    expect(sending.queryByLabelText(/^orb /)).toBeNull();
  });
  it("the working line, a sent message's line and a turn's numbers are one height: each takes the other's place", async () => {
    const view = await render(<><StatusLine activity="Reading…" /><StatusLine pending="sent" /><Row row={reply(8)} /></>);
    const heights = [view.getByLabelText("Working"), view.getByTestId("status-sent"), view.getByTestId("reply-line")].map((n) => {
      const { minHeight, marginTop, marginBottom, marginVertical } = StyleSheet.flatten(n.props.style);
      return [minHeight, marginTop, marginBottom, marginVertical];
    });
    expect(heights).toEqual([[28, undefined, undefined, undefined], [28, undefined, undefined, undefined], [28, undefined, undefined, undefined]]);
  });
  it("a turn's numbers are redrawn when they change", async () => {
    const row = (secs: number) => listRows([reply(secs)])[0];
    const view = await render(<Row row={row(8)} />);
    await view.rerender(<Row row={row(9)} />);
    expect(view.getByText("9s")).toBeTruthy();
  });
  it("the line under a reply copies the whole reply, and says so for a moment", async () => {
    const Clipboard = require("expo-clipboard");
    jest.useFakeTimers();
    const rows = listRows(replyRows([
      { kind: "message", role: "user", text: "go" },
      { kind: "message", role: "assistant", text: "Looking first." },
      { kind: "tools", calls: [{ k: "shell", t: "Bash", d: "ls" }] },
      { kind: "message", role: "assistant", text: "Done:\n\n```\nnpm test\n```" },
    ], false));
    expect(rows.map((r: any) => r.kind)).toEqual(["message", "message", "tools", "message", "copy"]);
    const view = await render(<Row row={rows[4]} />);
    await fireEvent.press(view.getByLabelText("Copy reply"));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith("Looking first.\n\nDone:\n\n```\nnpm test\n```");
    expect(view.getByText("Copied")).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(view.queryByText("Copied")).toBeNull();
    expect(view.getByLabelText("Copy reply")).toBeTruthy();
    jest.useRealTimers();
  });
  it("each code block of a reply has its own button, which copies just that block", async () => {
    const Clipboard = require("expo-clipboard");
    const view = await render(<Row row={{ kind: "message", role: "assistant", key: "c", text: "Run:\n\n```sh\nnpm ci\n```\n\nthen\n\n    npm test\n\n```mermaid\nflowchart TD\n  A --> B\n```" }} />);
    const buttons = view.getAllByLabelText("Copy code");
    expect(buttons).toHaveLength(2); // the drawn diagram has none
    await fireEvent.press(buttons[0]);
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith("npm ci");
    await fireEvent.press(view.getByLabelText("Copy code"));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith("npm test");
  });
  it("the person's message from the log has no pending note", async () => {
    const view = await render(<Row row={session()[0]} />);
    expect(view.queryByTestId("pending-sending")).toBeNull();
  });
  it("a message another agent sent is outlined under its sender's name, not drawn as the person's", async () => {
    const { useTerminals } = require("@/stores");
    const { ChatMachine } = require("./rows");
    useTerminals.setState({ byMachine: { m1: { terminals: { t8q: { address: "t8q", status: { app: "claude-code" }, title: "Claude Code - SDK 57 implementation", cwd: "/srv/work/ripple" } } } } });
    const named = await render(<ChatMachine.Provider value="m1"><Row row={{ kind: "message", role: "user", text: "Done", from: { address: "t8q", name: null }, key: "f0" }} /></ChatMachine.Provider>);
    expect(named.getByText("From SDK 57 implementation")).toBeTruthy(); // the session's title, not its terminal id
    // a finished plain shell names nothing ("shell"); a helper terminal an agent started takes its parent's title
    const { agentTitle } = require("./rows");
    const terms = { t8q: { address: "t8q", status: { app: "claude-code" }, title: "Claude Code - SDK 57", cwd: "/x" }, t1q1: { address: "t1q1", state: "finished", title: "" }, t1q2: { address: "t1q2", parent: "t8q" } };
    expect(agentTitle(terms, "t1q1")).toBeNull();
    expect(agentTitle(terms, "t1q2")).toBe("SDK 57");
    const view = await render(<Row row={{ kind: "message", role: "user", text: "Done: tests pass", from: { address: "t8q", name: "sdk57-impl" }, key: "f1" }} />);
    expect(view.getByText("From sdk57-impl")).toBeTruthy();
    expect(view.getByLabelText("message from sdk57-impl")).toBeTruthy();
    expect(view.getByText("Done: tests pass")).toBeTruthy();
    // on the left: it isn't the person's
    expect(StyleSheet.flatten(view.getByLabelText("message from sdk57-impl").props.style).alignItems).toBe("flex-start");
  });
  it("hc's notice is a quiet line; a tap opens its terminal while it's still there", async () => {
    const { useTerminals } = require("@/stores");
    const { ChatMachine } = require("./rows");
    const { router } = require("expo-router");
    useTerminals.setState({ byMachine: { m1: { terminals: { t1pm: { address: "t1pm" } } } } });
    const view = await render(<ChatMachine.Provider value="m1"><Row row={{ kind: "notice", text: "t1pm exited (signal 1)", terminal: "t1pm", key: "n1" }} /></ChatMachine.Provider>);
    const style = StyleSheet.flatten(view.getByLabelText("hc: t1pm exited (signal 1)").props.style);
    expect([style.alignSelf, style.borderWidth]).toEqual(["center", 1]); // centred and outlined, as another agent's message
    await fireEvent.press(view.getByLabelText("hc: t1pm exited (signal 1)"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "m1", address: "t1pm" } });
  });
  it("a compaction boundary renders centred with its label", async () => {
    const view = await render(<Row row={{ kind: "compact", text: "Conversation compacted · 131k → 15k", key: "c1" }} />);
    expect(view.getByText("Conversation compacted · 131k → 15k")).toBeTruthy();
    expect(view.getByLabelText("Conversation compacted · 131k → 15k")).toBeTruthy();
  });
});
