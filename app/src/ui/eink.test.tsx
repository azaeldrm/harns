import { act, fireEvent, render } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import path from "path";
import type { ReactNode } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { rangeColor } from "@harns/core/model/tones.js";
import { setCoalesceTerminals } from "@/services/links";
import { memoryBacking } from "@/storage/backing";
import { useSettings } from "@/stores";
import { createSettingsStore, DEFAULT_SETTINGS, type ColorTheme } from "@/stores/settings";
import { Composer } from "./Composer";
import { Sheet } from "./components";
import { Logo } from "./motion/Logo";
import { Spinner } from "./motion/Spinner";
import { Splash } from "./motion/Splash";
import { useMotion } from "./motion/useMotion";
import { TextInput } from "./Text";
import { PaneSheet } from "./PaneSheet";
import { Busy, sheetOptions, ScrollView, stackOptions } from "./still";
import { ThemeProvider, themeFor } from "./theme";
import { AgentDrawer } from "./tree/AgentDrawer";
import { StatusMark } from "./tree/marks";

jest.mock("expo-router", () => ({ ...jest.requireActual("expo-router"), useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]) }));
// the drawer's drag, as its options: a test releases it by calling onDeactivate
let drag: { onDeactivate: (e: { translationX: number; velocityX: number }) => void };
jest.mock("react-native-gesture-handler", () => ({
  ...jest.requireActual("react-native-gesture-handler"),
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: (config: typeof drag) => (drag = config),
}));

jest.mock("@/services/links", () => ({ ...jest.requireActual("@/services/links"), setCoalesceTerminals: jest.fn() }));

const OTHERS: ColorTheme[] = ["mono", "harns", "lively"];
const under = (name: ColorTheme, ui: ReactNode) => render(<ThemeProvider name={name}>{ui}</ThemeProvider>);

/** WCAG's contrast between two #rrggbb colours (1 to 21). */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** What moves a view in Reanimated, watched: a still form starts none of it. (A shared value alone only holds a number:
 * the composer's keeps the recorder's levels.) */
const MOVING = ["useAnimatedStyle", "useFrameCallback", "useDerivedValue", "withTiming", "withRepeat"] as const;
const watchMotion = () => MOVING.map((name) => jest.spyOn(Reanimated as unknown as Record<string, () => unknown>, name));

afterEach(() => { jest.restoreAllMocks(); useSettings.getState().update({ ...DEFAULT_SETTINGS }); });

describe("E Ink: the theme", () => {
  it("is black on white, every text colour at 4.5:1 or better", () => {
    const { c, eink } = themeFor("eink");
    expect([eink, c.background, c.foreground]).toEqual([true, "#ffffff", "#000000"]);
    for (const text of [c.foreground, c.muted, c.dim, c.idle, c.accent, c.working, c.blocked, c.done]) {
      expect(contrast(text, c.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, c.selected)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(c.codeFg, c.codeBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps bars black from empty to full, where Monochrome's start light", () => {
    for (const share of [0, 0.5, 0.9, 1]) expect(rangeColor(themeFor("eink").c, share)).toBe("#000000");
    expect(rangeColor(themeFor("mono").c, 0)).toBe("#9a9fa2");
  });
  it("has a black cursor in its text fields, and leaves Android's in the others", async () => {
    expect((await under("eink", <TextInput testID="in" />)).getByTestId("in").props.cursorColor).toBe("#000000");
    expect((await under("mono", <TextInput testID="in" />)).getByTestId("in").props.cursorColor).toBeUndefined();
  });
  it("is the only still one", () => {
    for (const name of OTHERS) expect(themeFor(name).eink).toBe(false);
  });
  it("is remembered", () => {
    const backing = memoryBacking();
    createSettingsStore(backing).getState().update({ colors: "eink" });
    expect(createSettingsStore(backing).getState().colors).toBe("eink");
  });
});

describe("E Ink: nothing moves", () => {
  it("useMotion is off with Android's animations on", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
    function Probe() { return <Text>{useMotion() ? "animate" : "still"}</Text>; }
    expect((await under("eink", <Probe />)).getByText("still")).toBeTruthy();
    expect((await under("mono", <Probe />)).getByText("animate")).toBeTruthy();
  });

  const STILL: [string, ReactNode][] = [
    ["spinner", <Spinner key="s" />],
    ["logo", <Logo key="l" working />],
    ["splash", <Splash key="s" onShown={() => {}} />],
    ["working mark", <StatusMark key="w" state="working" />],
    ["busy mark", <Busy key="b" color="#000000" />],
    ["composer with a mic", <Composer key="c" text="hi" onChangeText={() => {}} onSend={() => {}} record={{ start: async () => {}, stop: async () => null, cancel: () => {}, onLevel: () => () => {} }} />],
    ["drawer", <AgentDrawer key="d" ><View /></AgentDrawer>],
    ["pane sheet", <PaneSheet key="p" contentKey="m1" label="machine card" onClose={() => {}}><View /></PaneSheet>],
  ];
  it.each(STILL)("the %s starts no animation", async (_name, ui) => {
    const spies = watchMotion();
    await under("eink", ui);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("says each state in words or a still mark", async () => {
    expect((await under("eink", <StatusMark state="working" />)).getByText("Working")).toBeTruthy();
    expect((await under("eink", <StatusMark state="blocked" />)).getByText("Needs you")).toBeTruthy();
    expect((await under("eink", <StatusMark state="done" />)).getByLabelText("Done, not yet seen")).toBeTruthy();
    expect((await under("eink", <Spinner />)).getByLabelText("working")).toBeTruthy();
    expect((await under("eink", <Busy color="#000000" />)).getByLabelText("busy")).toBeTruthy();
    // Monochrome leaves "working" to its orb, as before
    expect((await under("mono", <StatusMark state="working" />)).toJSON()).toBeNull();
  });

  it("hands the native splash over once laid out, with nothing drawn over the app", async () => {
    const shown = jest.fn();
    const view = await under("eink", <Splash onShown={shown} />);
    await fireEvent(view.getByTestId("splash-still"), "layout");
    expect(shown).toHaveBeenCalled();
    expect(view.queryByTestId("splash")).toBeNull();
  });

  it("doesn't play the splash again when the theme leaves E Ink", async () => {
    useSettings.setState({ colors: "eink" });
    const Themed = () => <ThemeProvider name={useSettings((st) => st.colors)}><Splash onShown={() => {}} /></ThemeProvider>;
    const view = await render(<Themed />);
    expect(view.getByTestId("splash-still")).toBeTruthy();
    await act(async () => useSettings.setState({ colors: "mono" }));
    expect(view.queryByTestId("splash")).toBeNull();
    expect(view.queryByTestId("splash-still")).toBeNull();
    await act(async () => useSettings.setState({ colors: "eink" }));
    expect(view.getByTestId("splash-still")).toBeTruthy();
  });

  it("doesn't play the splash again after E Ink goes on and off", async () => {
    useSettings.setState({ colors: "mono" });
    const Themed = () => <ThemeProvider name={useSettings((st) => st.colors)}><Splash onShown={() => {}} /></ThemeProvider>;
    const view = await render(<Themed />);
    expect(view.getByTestId("splash")).toBeTruthy();
    await act(async () => useSettings.setState({ colors: "eink" }));
    await act(async () => useSettings.setState({ colors: "mono" }));
    expect(view.queryByTestId("splash")).toBeNull();
  });

  it("records as a dot and a timer, with no waveform", async () => {
    let play: (level: number, ms: number) => void = () => {};
    const record = { start: async () => {}, stop: async () => null, cancel: () => {}, onLevel: (f: typeof play) => { play = f; return () => {}; } };
    const view = await under("eink", <Composer text="" onChangeText={() => {}} onSend={() => {}} record={record} />);
    const spies = watchMotion();
    await act(async () => fireEvent.press(view.getByTestId("composer-mic")));
    expect(view.getByText("Recording 0:00")).toBeTruthy();
    await act(async () => play(0.8, 7_400));
    expect(view.getByText("Recording 0:07")).toBeTruthy();
    expect(view.getByTestId("composer-dot")).toBeTruthy();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  const modalType = (view: Awaited<ReturnType<typeof render>>) => {
    const find = (n: any): string | undefined => (!n || typeof n === "string" ? undefined : n.props?.animationType ?? (n.children ?? []).map(find).find(Boolean));
    return find(view.toJSON());
  };
  it.each([["eink", "none"], ...OTHERS.map((n) => [n, "slide"])] as [ColorTheme, string][])("a sheet under %s animates %s", async (name, type) => {
    expect(modalType(await under(name, <Sheet open onClose={() => {}} label="Pick"><View /></Sheet>))).toBe(type);
  });

  it("screens and sheets replace each other without a transition", () => {
    expect(stackOptions(true, "#fff")).toMatchObject({ animation: "none" });
    expect(sheetOptions(true, { sheetGrabberVisible: true })).toEqual({ presentation: "modal", animation: "none" });
    expect(stackOptions(false, "#000")).toEqual({ headerShown: false, contentStyle: { backgroundColor: "#000" } });
    expect(sheetOptions(false, { sheetGrabberVisible: true })).toEqual({ presentation: "formSheet", sheetGrabberVisible: true });
  });

  it("lists don't stretch or show bars", async () => {
    const still = await under("eink", <ScrollView testID="list" />);
    expect(still.getByTestId("list").props).toMatchObject({ overScrollMode: "never", showsVerticalScrollIndicator: false });
    const other = await under("mono", <ScrollView testID="list" />);
    expect(other.getByTestId("list").props.overScrollMode).toBeUndefined();
  });

  it("the drawer waits for the release, then is simply there; Close takes it away", async () => {
    const view = await under("eink", <AgentDrawer><Text>chat</Text></AgentDrawer>);
    expect(view.queryByLabelText("Agents")).toBeNull();
    await act(async () => drag.onDeactivate({ translationX: 40, velocityX: 0 }));
    expect(view.queryByLabelText("Agents")).toBeNull();
    await act(async () => drag.onDeactivate({ translationX: 300, velocityX: 0 }));
    expect(view.getByLabelText("Agents")).toBeTruthy();
    await act(async () => fireEvent.press(view.getByLabelText("Close agents")));
    expect(view.queryByLabelText("Agents")).toBeNull();
  });

  it.each([["eink", true], ...OTHERS.map((n) => [n, false])] as [ColorTheme, boolean][])("the app under %s holds the terminals back: %s", async (colors, on) => {
    useSettings.getState().update({ colors });
    await renderRouter(path.join(__dirname, "..", "app"), { initialUrl: "/settings" });
    expect(setCoalesceTerminals).toHaveBeenLastCalledWith(on);
  }, 20_000);

  it("a sheet's route is a page with a close button, and only under E Ink", async () => {
    const APP = path.join(__dirname, "..", "app");
    useSettings.getState().update({ colors: "eink" });
    const still = await renderRouter(APP, { initialUrl: "/machine-card" });
    expect(await still.findByLabelText("Machine card")).toBeTruthy();
    expect(still.getByLabelText("Close")).toBeTruthy();
    await still.unmount();
    useSettings.getState().update({ colors: "mono" });
    const sheet = await renderRouter(APP, { initialUrl: "/machine-card" });
    expect(await sheet.findByLabelText("Machine card")).toBeTruthy();
    expect(sheet.queryByLabelText("Close")).toBeNull();
  }, 20_000);
});
