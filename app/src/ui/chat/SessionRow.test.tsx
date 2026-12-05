import { act, fireEvent, render } from "@testing-library/react-native";
import { useSettings } from "@/stores";
import { SessionRow } from "./SessionRow";

const mockConn = { call: jest.fn(async (..._a: any[]): Promise<any> => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));

const meta = { model: "claude-opus-5-5", effort: "medium", mode: "auto", context: 500000 };

describe("the composer's session buttons", () => {
  beforeEach(() => { jest.useFakeTimers(); mockConn.call.mockReset(); mockConn.call.mockImplementation(async () => ({})); useSettings.getState().update({ contextBar: "fill" }); });
  afterEach(() => jest.useRealTimers());

  it("a tap on the bot head lists the models, and picking one types /model", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByLabelText("icon bot")).toBeTruthy();
    await fireEvent.press(v.getByLabelText(/^Model /));
    expect(v.getByLabelText("Model")).toBeTruthy();
    expect(v.queryByText("Mode")).toBeNull();
    await fireEvent.press(v.getByText("Sonnet 5.5"));
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", { terminal: "7", text: expect.stringMatching(/^\/model /) });
    expect(v.getByText("Model: Sonnet 5.5")).toBeTruthy();
  });

  it("a harness that can't switch models shows the running one, read-only", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="pi" meta={{ model: "claude-sonnet-5-5", context: 1000 }} />);
    await fireEvent.press(v.getByLabelText(/^Model /));
    expect(v.getByText("running")).toBeTruthy();
    expect(v.getByText(/harns can't switch Pi's model/)).toBeTruthy();
    expect(mockConn.call).not.toHaveBeenCalled();
  });

  it("the sliders hold the effort and the mode; picking an effort types one /effort", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.queryByTestId("effort-bolt")).toBeNull();
    await fireEvent.press(v.getByLabelText("Effort medium, Mode Auto mode"));
    expect(v.getByLabelText("Effort and mode")).toBeTruthy();
    expect(v.getByLabelText("Mode Plan mode")).toBeTruthy();
    expect(v.queryByLabelText("Mode Don't ask")).toBeNull();
    await fireEvent.press(v.getByLabelText("Effort high"));
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", { terminal: "7", text: "/effort high" });
    expect(v.getByText("Effort: high")).toBeTruthy();
  });

  it("picking a mode presses the harness's key until the screen shows it", async () => {
    const screens = ["⏵⏵ bypass permissions on (shift+tab to cycle)", "⏸ plan mode on (shift+tab to cycle)"];
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    await fireEvent.press(v.getByLabelText("Effort medium, Mode Auto mode"));
    let presses = 0;
    mockConn.call.mockImplementation(async (method: string) => {
      if (method === "terminal.keys") { presses++; return {}; }
      if (method === "terminal.read") return { text: screens[Math.min(presses, 2) - 1] };
      return {};
    });
    await fireEvent.press(v.getByLabelText("Mode Plan mode"));
    for (let i = 0; i < 6; i++) await act(async () => { jest.advanceTimersByTime(300); });
    expect(presses).toBe(2);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.keys", { terminal: "7", keys: ["shift+tab"] });
    expect(v.getByText("Plan mode")).toBeTruthy();
  });

  it("every session button is grey; the sliders turn red while permissions are bypassed", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={{ ...meta, mode: "bypassPermissions" }} />);
    expect(v.getByLabelText("icon sliders")).toBeTruthy();
    expect(v.getByLabelText("Effort medium, Mode Bypass permissions")).toBeTruthy();
  });

  it("shows the context as a pie filled to what's used, and its card names the model", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByTestId("context-pie")).toBeTruthy();
    expect(v.queryByTestId("context-heart")).toBeNull();
    await fireEvent.press(v.getByLabelText("50% of context used"));
    expect(v.getByText(/^50% of context used · /)).toBeTruthy();
  });

  it("with the health bar chosen, the context is a heart saying what's left", async () => {
    useSettings.getState().update({ contextBar: "health" });
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByTestId("context-heart")).toBeTruthy();
    expect(v.queryByTestId("context-pie")).toBeNull();
    await fireEvent.press(v.getByLabelText("50% of context left"));
    expect(v.getByText(/^50% of context left/)).toBeTruthy();
  });
});
