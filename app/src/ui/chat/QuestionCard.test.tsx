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

  it("shows the command it asks about above the question, so nothing is approved unseen (agy)", async () => {
    const agy = readFileSync(path.join(__dirname, "fixtures", "agy-command.txt"), "utf8"); // harns-layout's fixture
    const view = await render(<QuestionCard conn={connShowing(agy)} terminal="t4" program="antigravity" />);
    await act(async () => {});
    const shown = view.getByLabelText("What it asks about");
    expect(shown).toHaveTextContent(/\.\/deploy\.sh staging --now/);
    expect(shown).toHaveTextContent(/Reason: `deploy\.sh` changes what the staging server runs/);
    expect(view.getByText("Run this command?")).toBeTruthy();
  });

  it("shows Claude Code's command too", async () => {
    const view = await render(<QuestionCard conn={connShowing(screen)} terminal="t3" program="claude-code" />);
    await act(async () => {});
    expect(view.getByLabelText("What it asks about")).toHaveTextContent(/touch perm-test\.txt/);
  });

  it("tapping an option presses the keys that choose it", async () => {
    const conn = connShowing(screen, screen);
    const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
    await act(async () => {});
    await fireEvent.press(view.getAllByLabelText(/^option /)[0]);
    const keys = conn.call.mock.calls.find((c) => c[0] === "terminal.keys");
    expect(keys?.[1]).toMatchObject({ terminal: "t3" });
    expect((keys?.[1] as unknown as { keys: string[] }).keys.at(-1)).toBe("enter");
  });

  it("presses nothing when the screen no longer shows that question", async () => {
    const conn = connShowing(screen, "$ ");
    const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
    await act(async () => {});
    await fireEvent.press(view.getAllByLabelText(/^option /)[0]);
    expect(conn.call.mock.calls.some((c) => c[0] === "terminal.keys")).toBe(false);
  });

  it("after answering, the next question of a multi-step prompt can be answered (R10)", async () => {
    const next = screen.replace("Do you want to proceed?", "Do you want to make this edit?");
    let pressed = false; // the screen shows the next question once the first is answered
    const conn = { call: jest.fn(async (method: string, _params?: unknown) => { if (method === "terminal.keys") { pressed = true; return {}; } return method === "terminal.read" ? { text: pressed ? next : screen } : {}; }) };
    jest.useFakeTimers();
    try {
      const view = await render(<QuestionCard conn={conn} terminal="t3" program="claude-code" />);
      await act(async () => {});
      await fireEvent.press(view.getAllByLabelText(/^option /)[0]);
      await act(async () => { jest.advanceTimersByTime(1600); });
      await act(async () => {});
      expect(view.getByText("Do you want to make this edit?")).toBeTruthy();
      expect(view.getAllByLabelText(/^option /)[0].props.accessibilityState?.disabled ?? false).toBe(false);
    } finally { jest.useRealTimers(); }
  });
});
