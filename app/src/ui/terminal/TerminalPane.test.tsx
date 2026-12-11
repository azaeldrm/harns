import { act, fireEvent, render } from "@testing-library/react-native";
import { AppState } from "react-native";
import { useSettings } from "@/stores";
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

  it("draws at the saved text size, and saves the one a pinch reaches", async () => {
    useSettings.getState().update({ terminalFontSize: 13 });
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    expect(v.getByLabelText("Terminal").props).toMatchObject({ fontSize: 13, minFontSize: 8, maxFontSize: 24 });
    await fireEvent(v.getByLabelText("Terminal"), "fontSize", { nativeEvent: { size: 14 } });
    expect(useSettings.getState().terminalFontSize).toBe(14);
    expect(v.getByLabelText("Terminal").props.fontSize).toBe(14);
  });

  it("draws monochrome only when asked", async () => {
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    expect(v.getByLabelText("Terminal").props.monochrome).toBe(false);
    await v.rerender(<TerminalPane machine="m1" address="t7" monochrome />);
    expect(v.getByLabelText("Terminal").props.monochrome).toBe(true);
  });

  it("sends the view's size again when the app comes back to the front, until it's left", async () => {
    const v = await render(<TerminalPane machine="m1" address="t7" />);
    await fireEvent(v.getByLabelText("Terminal"), "resize", { nativeEvent: { cols: 61, rows: 33 } });
    mockStream.resize.mockClear();
    await toApp("background");
    expect(mockStream.resize).not.toHaveBeenCalled();
    await toApp("active");
    expect(mockStream.resize.mock.calls).toEqual([[61, 33]]);
    await act(async () => { await v.unmount(); });
    expect(appListeners).toEqual([]);
  });
});
