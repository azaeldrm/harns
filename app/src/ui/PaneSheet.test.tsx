import { act, fireEvent, render } from "@testing-library/react-native";
import { useContext } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import * as Reanimated from "react-native-reanimated";
import type { ColorTheme } from "@/stores/settings";
import { ThemeProvider } from "@/ui/theme";
import { CLOSE_MAX, FLICK, PANEL_MAX_WIDTH, PaneSheet, PaneSheetScroll, settlesClosed } from "./PaneSheet";

const MOVING = ["useAnimatedStyle", "useFrameCallback", "useDerivedValue", "withTiming", "withRepeat"] as const;
const watchMotion = () => MOVING.map((name) => jest.spyOn(Reanimated as unknown as Record<string, () => unknown>, name));
const flat = (el: any) => StyleSheet.flatten(el.props.style);
const under = (name: ColorTheme, ui: React.ReactElement) => render(<ThemeProvider name={name}>{ui}</ThemeProvider>);

function panOf(node: any) {
  let cur = node;
  while (cur && !cur.props?.__pan) cur = cur.parent;
  return cur?.props?.__pan;
}

afterEach(() => { jest.restoreAllMocks(); });

describe("PaneSheet", () => {
  it("settlesClosed closes past the distance threshold or on a downward flick, and keeps open on an upward flick", () => {
    expect(settlesClosed(60, 300, 0)).toBe(false);
    expect(settlesClosed(101, 300, 0)).toBe(true);
    expect(settlesClosed(CLOSE_MAX + 1, 900, 0)).toBe(true); // capped at CLOSE_MAX on tall panels
    expect(settlesClosed(20, 400, FLICK + 1)).toBe(true);
    expect(settlesClosed(200, 400, -(FLICK + 1))).toBe(false);
  });

  it("caps width at PANEL_MAX_WIDTH, centres within the pane, and dismisses on scrim tap", async () => {
    const onClose = jest.fn();
    const v = await under("mono", (
      <PaneSheet contentKey="m1" label="machine card" onClose={onClose}>
        <Text>Card body</Text>
      </PaneSheet>
    ));
    expect(flat(v.getByTestId("pane-sheet-overlay"))).toMatchObject({
      position: "absolute",
      justifyContent: "flex-end",
      alignItems: "center",
      overflow: "hidden",
    });
    expect(flat(v.getByTestId("pane-sheet"))).toMatchObject({
      width: "100%",
      maxWidth: PANEL_MAX_WIDTH,
      maxHeight: "86%",
    });
    await fireEvent.press(v.getByLabelText("Close machine card"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("dismisses on a downward swipe on the handle or body, and stays open on a short or canceled drag", async () => {
    const onClose = jest.fn();
    const v = await under("mono", (
      <PaneSheet contentKey="m1" label="machine card" onClose={onClose}>
        <Text>Card body</Text>
      </PaneSheet>
    ));
    const handle = panOf(v.getByTestId("pane-sheet-handle"));
    const body = panOf(v.getByTestId("pane-sheet-body"));
    expect(body.enabled).toBe(true);

    // short drag snaps back
    await act(async () => {
      handle.onActivate();
      handle.onUpdate({ translationY: 40 });
      handle.onDeactivate({ translationY: 40, velocityY: 0, canceled: false });
    });
    expect(onClose).not.toHaveBeenCalled();

    // canceled drag stays open
    await act(async () => {
      body.onActivate();
      body.onDeactivate({ translationY: 200, velocityY: 800, canceled: true });
    });
    expect(onClose).not.toHaveBeenCalled();

    // downward flick closes
    await act(async () => {
      handle.onActivate();
      handle.onUpdate({ translationY: 30 });
      handle.onDeactivate({ translationY: 30, velocityY: FLICK + 100, canceled: false });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("disables body swipe while scrolled down, keeps handle swipe active, and resets when swapped", async () => {
    let report: ((y: number) => void) | null = null;
    function ScrollSpy() { report = useContext(PaneSheetScroll); return <Text>Body</Text>; }
    const onClose = jest.fn();
    const v = await under("mono", (
      <PaneSheet contentKey="m1" label="machine card" onClose={onClose}>
        <ScrollSpy />
      </PaneSheet>
    ));
    expect(panOf(v.getByTestId("pane-sheet-body")).enabled).toBe(true);
    await act(async () => { report?.(48); });
    expect(panOf(v.getByTestId("pane-sheet-body")).enabled).toBe(false);

    // handle swipe still works while scrolled
    await act(async () => {
      const handle = panOf(v.getByTestId("pane-sheet-handle"));
      handle.onActivate();
      handle.onDeactivate({ translationY: 160, velocityY: 0, canceled: false });
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // swapping contentKey resets scroll state so body swipe is active again
    await v.rerender(
      <ThemeProvider name="mono">
        <PaneSheet contentKey="m2" label="machine card" onClose={onClose}>
          <ScrollSpy />
        </PaneSheet>
      </ThemeProvider>,
    );
    expect(panOf(v.getByTestId("pane-sheet-body")).enabled).toBe(true);
  });

  it("starts no animation under E Ink, draws flat with a clear scrim, and closes on swipe release", async () => {
    const spies = watchMotion();
    const onClose = jest.fn();
    const v = await under("eink", (
      <PaneSheet contentKey="m1" label="machine card" onClose={onClose}>
        <Text>Card body</Text>
      </PaneSheet>
    ));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(flat(v.getByTestId("pane-sheet"))).toMatchObject({ elevation: 0, borderWidth: 2, borderBottomWidth: 0 });
    expect(flat(v.getByTestId("pane-sheet-scrim")).backgroundColor).toBeUndefined();

    await act(async () => {
      panOf(v.getByTestId("pane-sheet-handle")).onDeactivate({ translationY: 160, velocityY: 0, canceled: false });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("starts no animation when Android reduce-motion is enabled", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const onClose = jest.fn();
    const v = await under("mono", (
      <PaneSheet contentKey="m1" label="agent actions" onClose={onClose}>
        <View />
      </PaneSheet>
    ));
    await act(async () => {});
    const spies = watchMotion();
    await v.rerender(
      <ThemeProvider name="mono">
        <PaneSheet contentKey="m2" label="agent actions" onClose={onClose}>
          <View />
        </PaneSheet>
      </ThemeProvider>,
    );
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(flat(v.getByTestId("pane-sheet-scrim")).backgroundColor).toBe("rgba(0,0,0,0.45)");
    await fireEvent.press(v.getByLabelText("Close agent actions"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
