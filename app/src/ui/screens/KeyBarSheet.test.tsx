import { act, fireEvent, render } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { PaneSheetDrag } from "@/ui/PaneSheet";
import { DEFAULT_KEYBAR } from "@/ui/terminal/keybar";
import { ThemeProvider } from "@/ui/theme";
import { KeyBarSheet, moveKey } from "./KeyBarSheet";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));

function panOf(node: any) {
  let cur = node;
  while (cur && !cur.props?.__pan) cur = cur.parent;
  return cur?.props?.__pan;
}

const onBarIds = (v: Awaited<ReturnType<typeof render>>) =>
  v.getAllByLabelText(/^on bar /).map((n) => String(n.props.accessibilityLabel).replace(/^on bar /, ""));

beforeEach(() => {
  useSettings.getState().update({ ...DEFAULT_SETTINGS });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("KeyBarSheet", () => {
  it("moveKey reorders cleanly and ignores out-of-range moves", () => {
    expect(moveKey(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveKey(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveKey(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"]);
    expect(moveKey(["a", "b", "c"], -1, 1)).toEqual(["a", "b", "c"]);
    expect(moveKey(["a", "b", "c"], 1, 5)).toEqual(["a", "b", "c"]);
  });

  it("adds available keys to the end and removes keys from the bar", async () => {
    const v = await render(<KeyBarSheet />);
    expect(onBarIds(v)).toEqual([...DEFAULT_KEYBAR]);
    expect(v.getByLabelText("Reset to default").props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(v.getByLabelText("Add shift+tab"));
    expect(useSettings.getState().terminalKeys).toEqual([...DEFAULT_KEYBAR, "shift+tab"]);
    expect(v.queryByLabelText("Add shift+tab")).toBeNull();
    expect(v.getByLabelText("Reset to default").props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(v.getByLabelText("Remove alt"));
    expect(useSettings.getState().terminalKeys).not.toContain("alt");
    expect(v.getByLabelText("Add alt")).toBeTruthy();
  });

  it("prevents removing the last remaining key on the bar", async () => {
    useSettings.getState().update({ terminalKeys: ["enter"] });
    const v = await render(<KeyBarSheet />);
    const btn = v.getByLabelText("Remove enter");
    expect(btn.props.accessibilityState.disabled).toBe(true);
    expect(v.getByText("At least one key must stay on the bar.")).toBeTruthy();
    await fireEvent.press(btn);
    expect(useSettings.getState().terminalKeys).toEqual(["enter"]);
  });

  it("reorders keys by long-press drag and locks scrolling and PaneSheet body pan while dragging", async () => {
    useSettings.getState().update({ terminalKeys: ["esc", "tab", "enter"] });
    const setSheetDrag = jest.fn();
    const v = await render(
      <PaneSheetDrag.Provider value={setSheetDrag}>
        <KeyBarSheet inPane />
      </PaneSheetDrag.Provider>,
    );
    expect(onBarIds(v)).toEqual(["esc", "tab", "enter"]);
    expect(v.getByTestId("key-bar-scroll").props.scrollEnabled).toBe(true);

    const pan = panOf(v.getByLabelText("on bar esc"));
    await act(async () => { pan.onActivate(); });
    expect(v.getByTestId("key-bar-scroll").props.scrollEnabled).toBe(false);
    expect(setSheetDrag).toHaveBeenLastCalledWith(true);

    await act(async () => {
      pan.onUpdate({ translationX: 0, translationY: 120, absoluteY: 240 });
      pan.onDeactivate({ canceled: false });
    });
    expect(v.getByTestId("key-bar-scroll").props.scrollEnabled).toBe(true);
    expect(setSheetDrag).toHaveBeenLastCalledWith(false);
    expect(useSettings.getState().terminalKeys).toEqual(["tab", "enter", "esc"]);
    expect(onBarIds(v)).toEqual(["tab", "enter", "esc"]);
  });

  it("supports Move up / Move down accessibility actions and Reset to default", async () => {
    useSettings.getState().update({ terminalKeys: ["esc", "tab", "enter"] });
    const v = await render(<KeyBarSheet />);
    await act(async () => {
      await fireEvent(v.getByLabelText("on bar esc"), "accessibilityAction", { nativeEvent: { actionName: "moveDown" } });
    });
    expect(useSettings.getState().terminalKeys).toEqual(["tab", "esc", "enter"]);

    await act(async () => {
      await fireEvent(v.getByLabelText("on bar enter"), "accessibilityAction", { nativeEvent: { actionName: "moveUp" } });
    });
    expect(useSettings.getState().terminalKeys).toEqual(["tab", "enter", "esc"]);

    await fireEvent.press(v.getByLabelText("Reset to default"));
    expect(useSettings.getState().terminalKeys).toEqual([...DEFAULT_KEYBAR]);
  });

  it("uses zero Reanimated animations under E Ink and reduced motion while still reordering and styling dashed disabled controls", async () => {
    useSettings.getState().update({ terminalKeys: ["esc", "tab", "enter"] });
    const moving = ["useAnimatedStyle", "useFrameCallback", "useDerivedValue", "withTiming", "withRepeat"] as const;
    const spies = moving.map((name) => jest.spyOn(Reanimated as unknown as Record<string, () => unknown>, name));

    const v = await render(
      <ThemeProvider name="eink">
        <KeyBarSheet />
      </ThemeProvider>,
    );
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    const pan = panOf(v.getByLabelText("on bar enter"));
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: -120, absoluteY: 80 });
      pan.onDeactivate({ canceled: false });
    });
    expect(useSettings.getState().terminalKeys).toEqual(["enter", "esc", "tab"]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    await act(async () => { useSettings.getState().update({ terminalKeys: ["enter"] }); });
    expect(StyleSheet.flatten(v.getByLabelText("Remove enter").props.style).borderStyle).toBe("dashed");

    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const reduced = await render(
      <ThemeProvider name="mono">
        <KeyBarSheet />
      </ThemeProvider>,
    );
    await act(async () => { useSettings.getState().update({ terminalKeys: ["esc", "enter"] }); });
    const rPan = panOf(reduced.getByLabelText("on bar enter"));
    await act(async () => {
      rPan.onActivate();
      rPan.onUpdate({ translationX: 0, translationY: -80, absoluteY: 60 });
      rPan.onDeactivate({ canceled: false });
    });
    expect(useSettings.getState().terminalKeys).toEqual(["enter", "esc"]);
  });
});
