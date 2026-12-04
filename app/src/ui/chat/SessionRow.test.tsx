import { act, fireEvent, render } from "@testing-library/react-native";
import { useSettings } from "@/stores";
import { EFFORT_SETTLE_MS, SessionRow } from "./SessionRow";

const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));

const meta = { model: "claude-opus-5-5", effort: "medium", mode: "auto", context: 500000 };

describe("the composer's session buttons", () => {
  beforeEach(() => { jest.useFakeTimers(); mockConn.call.mockClear(); useSettings.getState().update({ contextBar: "fill" }); });
  afterEach(() => jest.useRealTimers());

  it("moves the effort a level per tap, says so, and types one /effort once the taps stop", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    await fireEvent.press(v.getByLabelText("Effort medium"));
    expect(v.getByText("Effort: high")).toBeTruthy();
    await fireEvent.press(v.getByLabelText("Effort high"));
    expect(v.getByText("Effort: xhigh")).toBeTruthy();
    expect(mockConn.call).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(EFFORT_SETTLE_MS); });
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", { terminal: "7", text: "/effort xhigh" });
  });

  it("long-pressing the bolt lists the models and efforts", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    await fireEvent(v.getByLabelText("Effort medium"), "longPress");
    expect(v.getByText("Sonnet 5.5")).toBeTruthy();
    expect(v.getByText("xhigh")).toBeTruthy();
  });

  it("shows the mode by its own icon and the context as a ring filled to what's used", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByLabelText("Mode Auto mode")).toBeTruthy();
    expect(v.getByLabelText("icon play")).toBeTruthy();
    expect(v.getByTestId("context-ring")).toBeTruthy();
    expect(v.queryByTestId("context-heart")).toBeNull();
    await fireEvent.press(v.getByLabelText("50% of context used"));
    expect(v.getByText("50% of context used")).toBeTruthy();
  });
  it("with the health bar chosen, the context is a heart saying what's left", async () => {
    useSettings.getState().update({ contextBar: "health" });
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByTestId("context-heart")).toBeTruthy();
    expect(v.queryByTestId("context-ring")).toBeNull();
    await fireEvent.press(v.getByLabelText("50% of context left"));
    expect(v.getByText("50% of context left")).toBeTruthy();
  });
});
