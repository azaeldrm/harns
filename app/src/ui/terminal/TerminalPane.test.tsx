import { act, fireEvent, render } from "@testing-library/react-native";
import { router } from "expo-router";
import { AppState, Dimensions, StyleSheet } from "react-native";
import { AttachSession } from "@/services/attach";
import { useSettings, useUi } from "@/stores";
import { DEFAULT_SETTINGS, type ColorTheme } from "@/stores/settings";
import { ThemeProvider } from "../theme";
import { DEFAULT_KEYBAR } from "./keybar";
import { TerminalPane } from "./TerminalPane";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]),
}));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
const mockStream = { write: jest.fn(), resize: jest.fn(), close: jest.fn(async () => "closed") };
const mockConn = { open: jest.fn(async () => mockStream) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));

describe("the terminal pane", () => {
  let appListeners: ((state: string) => void)[] = [];
  const origWindow = Dimensions.get("window");
  const origScreen = Dimensions.get("screen");
  beforeEach(() => {
    appListeners = [];
    (router.push as jest.Mock).mockClear();
    mockStream.write.mockClear();
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    useUi.setState({ panel: null });
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, fn: (state: string) => void) => {
      appListeners.push(fn);
      return { remove: () => { appListeners = appListeners.filter((l) => l !== fn); } };
    }) as never);
  });
  afterEach(() => {
    Dimensions.set({ window: origWindow, screen: origScreen });
  });
  const toApp = (state: string) => act(() => { for (const fn of appListeners) fn(state); });
  /** The native view laying itself out: its first size, which the pane waits for before attaching. */
  const measure = (v: { getByLabelText: (l: string) => any }, cols = 61, rows = 33) =>
    fireEvent(v.getByLabelText("Terminal"), "resize", { nativeEvent: { cols, rows } });

  it("attaches only once the view has measured itself, at its size", async () => {
    mockConn.open.mockClear();
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    expect(mockConn.open).not.toHaveBeenCalled();
    await measure(v, 47, 52);
    expect(mockConn.open).toHaveBeenCalledTimes(1);
    expect((mockConn.open.mock.calls[0] as any[])[1]).toMatchObject({ terminal: "t7", cols: 47, rows: 52 });
    await measure(v, 47, 40);
    expect(mockConn.open).toHaveBeenCalledTimes(1);
  });

  it("draws at the saved text size, and saves the one a pinch reaches", async () => {
    useSettings.getState().update({ terminalFontSize: 13 });
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    expect(v.getByLabelText("Terminal").props).toMatchObject({ fontSize: 13, minFontSize: 8, maxFontSize: 24 });
    await fireEvent(v.getByLabelText("Terminal"), "fontSize", { nativeEvent: { size: 14 } });
    expect(useSettings.getState().terminalFontSize).toBe(14);
    expect(v.getByLabelText("Terminal").props.fontSize).toBe(14);
  });

  it("draws monochrome and batches output under E Ink only, switching without attaching again", async () => {
    const batching = jest.spyOn(AttachSession.prototype, "setBatching");
    const pane = (name: ColorTheme) => <ThemeProvider name={name}><TerminalPane machine="m1" address="t7" /></ThemeProvider>;
    mockConn.open.mockClear();
    const v = await render(pane("mono"));
    await measure(v);
    expect(v.getByLabelText("Terminal").props.monochrome).toBe(false);
    expect(batching.mock.calls.flat()).not.toContain(true);
    await v.rerender(pane("eink"));
    expect(v.getByLabelText("Terminal").props.monochrome).toBe(true);
    expect(batching).toHaveBeenLastCalledWith(true);
    await v.rerender(pane("lively"));
    expect(batching).toHaveBeenLastCalledWith(false);
    expect(mockConn.open).toHaveBeenCalledTimes(1);
    batching.mockRestore();
  });

  it("batches from the first attach under E Ink", async () => {
    const order: string[] = [];
    const batching = jest.spyOn(AttachSession.prototype, "setBatching").mockImplementation((on) => { order.push(`batching ${on}`); });
    const open = jest.spyOn(AttachSession.prototype, "open").mockImplementation(async () => { order.push("open"); });
    await measure(await render(<ThemeProvider name="eink"><TerminalPane machine="m1" address="t7" /></ThemeProvider>));
    expect(order.slice(0, 2)).toEqual(["batching true", "open"]);
    batching.mockRestore();
    open.mockRestore();
  });

  it("shows a held ctrl inverted under E Ink", async () => {
    const v = await render(<ThemeProvider name="eink"><TerminalPane machine="m1" address="t7" /></ThemeProvider>);
    await fireEvent.press(v.getByLabelText("key ctrl"));
    expect(StyleSheet.flatten(v.getByLabelText("key ctrl").props.style)).toMatchObject({ backgroundColor: "#000000" });
    expect(StyleSheet.flatten(v.getByText("ctrl").props.style)).toMatchObject({ color: "#ffffff" });
  });

  it("sends the view's size again when the app comes back to the front, until it's left", async () => {
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    await measure(v);
    mockStream.resize.mockClear();
    await toApp("background");
    expect(mockStream.resize).not.toHaveBeenCalled();
    await toApp("active");
    expect(mockStream.resize.mock.calls).toEqual([[61, 33]]);
    await act(async () => { await v.unmount(); });
    expect(appListeners).toEqual([]);
  });

  it("renders the configured key bar in order and sends CR for Enter (and ESC+CR with sticky alt)", async () => {
    const input = jest.spyOn(AttachSession.prototype, "input");
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    await measure(v);

    const keyLabels = () => v.getAllByLabelText(/^key /).map((n) => String(n.props.accessibilityLabel).replace(/^key /, ""));
    expect(keyLabels()).toEqual([...DEFAULT_KEYBAR]);

    await fireEvent.press(v.getByLabelText("key enter"));
    expect(input).toHaveBeenLastCalledWith("\r");

    await fireEvent.press(v.getByLabelText("key alt"));
    await fireEvent.press(v.getByLabelText("key enter"));
    expect(input).toHaveBeenLastCalledWith("\x1b\r");

    await act(async () => { useSettings.getState().update({ terminalKeys: ["shift+tab", "enter", "bksp"] }); });
    expect(keyLabels()).toEqual(["shift+tab", "enter", "bksp"]);
    expect(v.getByText("⇧tab")).toBeTruthy();

    await fireEvent.press(v.getByLabelText("key shift+tab"));
    expect(input).toHaveBeenLastCalledWith("\x1b[Z");
    await fireEvent.press(v.getByLabelText("key bksp"));
    expect(input).toHaveBeenLastCalledWith("\x7f");
    input.mockRestore();
  });

  it("long-pressing a key or the key bar opens the editor route on a phone and a panel on a tablet", async () => {
    const phone = { width: 412, height: 915, scale: 2, fontScale: 1 };
    Dimensions.set({ window: phone, screen: phone });
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    await fireEvent(v.getByLabelText("key enter"), "longPress");
    expect(router.push).toHaveBeenCalledWith("/terminal-keys");

    (router.push as jest.Mock).mockClear();
    await fireEvent(v.getByTestId("key-bar-area"), "longPress");
    expect(router.push).toHaveBeenCalledWith("/terminal-keys");

    (router.push as jest.Mock).mockClear();
    const tablet = { width: 1280, height: 800, scale: 2, fontScale: 1 };
    await act(async () => { Dimensions.set({ window: tablet, screen: tablet }); });
    await fireEvent(v.getByLabelText("key enter"), "longPress");
    expect(router.push).not.toHaveBeenCalled();
    expect(useUi.getState().panel).toEqual({ kind: "terminal-keys" });
  });
});
