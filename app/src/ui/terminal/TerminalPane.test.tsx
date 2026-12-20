import { act, fireEvent, render } from "@testing-library/react-native";
import { AppState, StyleSheet } from "react-native";
import { AttachSession } from "@/services/attach";
import { useSettings } from "@/stores";
import type { ColorTheme } from "@/stores/settings";
import { ThemeProvider } from "../theme";
import { TerminalPane } from "./TerminalPane";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]) }));
const mockStream = { write: jest.fn(), resize: jest.fn(), close: jest.fn(async () => "closed") };
const mockConn = { open: jest.fn(async () => mockStream) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));

describe("the terminal pane", () => {
  let appListeners: ((state: string) => void)[] = [];
  beforeEach(() => {
    appListeners = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, fn: (state: string) => void) => {
      appListeners.push(fn);
      return { remove: () => { appListeners = appListeners.filter((l) => l !== fn); } };
    }) as never);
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
});
