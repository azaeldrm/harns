import { act, fireEvent, render } from "@testing-library/react-native";
import { readFileSync } from "fs";
import path from "path";
import { QuestionCard } from "./QuestionCard";

const screen = readFileSync(path.join(__dirname, "fixtures", "claude-perm.txt"), "utf8"); // a real Claude Code permission prompt (harns-layout's fixture)

function connShowing(...screens: string[]) {
  let i = 0;
  return { call: jest.fn(async (method: string, _params?: unknown) => (method === "terminal.read" ? { text: screens[Math.min(i++, screens.length - 1)] } : {})) };
}

describe("QuestionCard", () => {
  it("shows the prompt's question and options", async () => {
    const conn = connShowing(screen);
    const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
    await act(async () => {});
    expect(view.getByText("Do you want to proceed?")).toBeTruthy();
    expect(view.getAllByLabelText(/^option /).length).toBeGreaterThanOrEqual(2);
  });

  it("tapping an option presses the keys that choose it", async () => {
    const conn = connShowing(screen, screen);
    const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
    await act(async () => {});
    await act(async () => { fireEvent.press(view.getAllByLabelText(/^option /)[0]); });
    const keys = conn.call.mock.calls.find((c) => c[0] === "terminal.keys");
    expect(keys?.[1]).toMatchObject({ terminal: "t3" });
    expect((keys?.[1] as unknown as { keys: string[] }).keys.at(-1)).toBe("enter");
  });

  it("presses nothing when the screen no longer shows that question", async () => {
    const conn = connShowing(screen, "$ ");
    const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
    await act(async () => {});
    await act(async () => { fireEvent.press(view.getAllByLabelText(/^option /)[0]); });
    expect(conn.call.mock.calls.some((c) => c[0] === "terminal.keys")).toBe(false);
  });
});
