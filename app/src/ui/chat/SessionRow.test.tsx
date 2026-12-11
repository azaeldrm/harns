import { rangeColor } from "@harns/core/model/tones.js";
import { act, fireEvent, render } from "@testing-library/react-native";
import { useSettings } from "@/stores";
import { themeFor } from "@/ui/theme";
import { processColor } from "react-native";
import { SessionRow } from "./SessionRow";

const mockConn = { call: jest.fn(async (..._a: any[]): Promise<any> => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));

const meta = { model: "claude-opus-5-5", effort: "medium", mode: "auto", context: 500000 };

/** A color as react-native-svg hands it to the native view. */
const svgColor = (color: string) => ({ type: 0, payload: processColor(color) });
/** The context pie's wedge as drawn: its path and fill. */
const pieWedge = (v: Awaited<ReturnType<typeof render>>) => {
  const { d, fill } = v.getByTestId("context-pie").queryAll((n) => !!n.props.d)[0].props;
  return { d, fill };
};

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

  it("the sliders hold the effort (a bar) and the mode; a level picked types one /effort", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    await fireEvent.press(v.getByLabelText("Effort medium, Mode Auto mode"));
    expect(v.getByLabelText("Effort and mode")).toBeTruthy();
    expect(v.getByLabelText("Mode Plan mode")).toBeTruthy();
    expect(v.queryByLabelText("Mode Don't ask")).toBeNull();
    expect(v.getByLabelText("Effort").props.accessibilityValue).toEqual({ text: "medium" });
    await fireEvent(v.getByLabelText("Effort"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", { terminal: "7", text: "/effort high" });
    expect(v.getByText("Effort: high")).toBeTruthy();
  });

  it("dragging the bar names the level under the finger and sends nothing until it's let go", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    await fireEvent.press(v.getByLabelText("Effort medium, Mode Auto mode"));
    const bar = v.getByTestId("effort-slider");
    // the track's box is unmeasured in tests (x 0, width 1): pageX 0.75 is the fourth of five stops
    const touch = (pageX: number) => ({ nativeEvent: { pageX } });
    await act(async () => { bar.props.onResponderGrant(touch(0.5)); });
    await act(async () => { bar.props.onResponderMove(touch(0.75)); });
    expect(v.getByTestId("effort-value").props.children).toBe("xhigh");
    expect(mockConn.call).not.toHaveBeenCalled();
    await act(async () => { bar.props.onResponderRelease(touch(0.75)); });
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", { terminal: "7", text: "/effort xhigh" });
  });

  it("the bar has a stop per level the harness offers (Pi's six)", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="pi" meta={{ model: "gpt-5.5", effort: "minimal", context: 1000 }} />);
    await fireEvent.press(v.getByLabelText(/^Effort minimal/));
    expect(v.getByLabelText("Effort").props.accessibilityValue).toEqual({ text: "minimal" });
    await fireEvent(v.getByLabelText("Effort"), "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
    expect(mockConn.call).toHaveBeenCalledWith("terminal.keys", { terminal: "7", keys: ["shift+tab"] }); // Pi cycles to "off"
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
    const c = themeFor("mono").c;
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByLabelText("icon bot").props.color).toBe(c.idle);
    expect(v.getByLabelText("icon sliders").props.color).toBe(c.idle);
    await v.rerender(<SessionRow machine="m" address="7" program="claude-code" meta={{ ...meta, mode: "bypassPermissions" }} />);
    expect(v.getByLabelText("Effort medium, Mode Bypass permissions")).toBeTruthy();
    expect(v.getByLabelText("icon sliders").props.color).toBe(c.blocked);
    expect(v.getByLabelText("icon bot").props.color).toBe(c.idle);
  });

  it("shows the context as a pie filled to what's used, and its card names the model", async () => {
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} />);
    expect(v.getByTestId("context-pie")).toBeTruthy();
    await fireEvent.press(v.getByLabelText("50% of context used"));
    expect(v.getByText(/^50% of context used · /)).toBeTruthy();
  });

  it("with the health bar chosen, the pie holds what's left, in the health bar's color, and says so", async () => {
    const c = themeFor("mono").c;
    const wedge = (color: string) => ({ d: expect.stringMatching(/^M12 12V4A8 8 0 0 1 /), fill: svgColor(color) });
    const used = (context: number) => ({ ...meta, context });
    const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={used(200000)} />);
    const filled = pieWedge(v);
    expect(filled).toEqual(wedge(c.idle));
    await act(async () => { useSettings.getState().update({ contextBar: "health" }); });
    await v.rerender(<SessionRow machine="m" address="7" program="claude-code" meta={used(800000)} />);
    expect(pieWedge(v)).toEqual({ d: filled.d, fill: svgColor(rangeColor(c, 0.8)) });
    await fireEvent.press(v.getByLabelText("20% of context left"));
    expect(v.getByText(/^20% of context left · /)).toBeTruthy();
  });

  describe("mode changes against Claude Code's real footer (recorded live: auto → manual → accept edits → plan)", () => {
    const footer = (m: string) => (m === "Ask before edits" ? "⏸ manual mode on" : `⏵⏵ ${m.toLowerCase()} on (shift+tab to cycle)`);
    const tick = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(250); }); };
    /** A stand-in whose Shift+Tab walks `cycle`, its footer redrawing `delay` ms after each press. */
    const claude = (cycle: string[], delay = 0) => {
      let at = 0, shown = 0, pressedAt = 0;
      mockConn.call.mockImplementation(async (method: string) => {
        if (method === "terminal.keys") { at = (at + 1) % cycle.length; pressedAt = Date.now(); return {}; }
        if (method === "terminal.read") { if (Date.now() - pressedAt >= delay) shown = at; return { text: `> \n ${footer(cycle[shown])}` }; }
        return {};
      });
      return { mode: () => cycle[at], presses: () => mockConn.call.mock.calls.filter((x) => x[0] === "terminal.keys").length };
    };
    const FIVE = ["Auto mode", "Bypass permissions", "Ask before edits", "Accept edits", "Plan mode"];
    const sheet = async (onError?: (e: string) => void) => {
      const v = await render(<SessionRow machine="m" address="7" program="claude-code" meta={meta} onError={onError} />);
      await fireEvent.press(v.getByLabelText("Effort medium, Mode Auto mode"));
      return v;
    };
    beforeEach(() => jest.setSystemTime(0));

    it("a mode the session can't reach (bypass without its flag) stops back where it started and says so", async () => {
      const cc = claude(["Auto mode", "Ask before edits", "Accept edits", "Plan mode"]);
      const errors: string[] = [];
      const v = await sheet((e) => errors.push(e));
      await fireEvent.press(v.getByLabelText("Mode Bypass permissions"));
      await tick(40);
      expect(cc.mode()).toBe("Auto mode");
      expect(cc.presses()).toBe(4);
      expect(errors).toEqual(["Bypass permissions isn't available in this session"]);
    });

    it("a footer slow to redraw isn't mistaken for the old mode: one press, no overshoot", async () => {
      const cc = claude(FIVE, 300);
      const errors: string[] = [];
      const v = await sheet((e) => errors.push(e));
      await fireEvent.press(v.getByLabelText("Mode Bypass permissions"));
      await tick(40);
      expect(cc.presses()).toBe(1);
      expect(cc.mode()).toBe("Bypass permissions");
      expect(errors).toEqual([]);
    });

    it("a second pick while the first is under way wins; the first stops", async () => {
      const cc = claude(FIVE, 100);
      const v = await sheet();
      await fireEvent.press(v.getByLabelText("Mode Plan mode"));
      await tick(1);
      await fireEvent.press(v.getByLabelText(/^Effort medium, Mode /));
      await fireEvent.press(v.getByLabelText("Mode Accept edits"));
      await tick(60);
      expect(cc.mode()).toBe("Accept edits");
    });

    it.each([1, 2, 3, 4, 5])("a second pick waits for the screen to show the first's last press (%i ticks in)", async (n) => {
      const cc = claude(FIVE, 100);
      const errors: string[] = [];
      const v = await sheet((e) => errors.push(e));
      await fireEvent.press(v.getByLabelText("Mode Plan mode"));
      for (let i = 0; i < n * 2; i++) await act(async () => { jest.advanceTimersByTime(50); });
      await fireEvent.press(v.getByLabelText(/^Effort medium, Mode /));
      await fireEvent.press(v.getByLabelText("Mode Accept edits"));
      await tick(60);
      expect([cc.mode(), errors]).toEqual(["Accept edits", []]);
    });

    it("a key that doesn't move the mode stops after one press", async () => {
      mockConn.call.mockImplementation(async (method: string) => (method === "terminal.read" ? { text: footer("Auto mode") } : {}));
      const errors: string[] = [];
      const v = await sheet((e) => errors.push(e));
      await fireEvent.press(v.getByLabelText("Mode Plan mode"));
      await tick(40);
      expect(mockConn.call.mock.calls.filter((x) => x[0] === "terminal.keys").length).toBe(1);
      expect(errors).toEqual(["Couldn't reach Plan mode"]);
    });

    it("leaving the chat stops a change under way", async () => {
      const cc = claude(FIVE, 100);
      const v = await sheet();
      await fireEvent.press(v.getByLabelText("Mode Plan mode"));
      await tick(1);
      const pressed = cc.presses();
      await v.unmount();
      await tick(40);
      expect(cc.presses()).toBe(pressed);
    });
  });
});

