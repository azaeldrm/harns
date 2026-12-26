import { act, fireEvent, render, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { Dimensions, StyleSheet } from "react-native";
import { installRoarMock, uninstallRoarMock } from "roar/testing";
import { useSettings, useUi } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { SettingsScreen } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));
const perms = jest.requireMock("@/services/watch-permissions");

beforeEach(() => {
  installRoarMock();
  useSettings.getState().update({ ...DEFAULT_SETTINGS });
});
afterEach(() => uninstallRoarMock());
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings", () => {
  it("is one centred column in a wide window, and keeps its gutters on a phone", async () => {
    const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const size = (width: number, height: number) => { const d = { width, height, scale: 2, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
    size(412, 915);
    const v = await render(<SettingsScreen />);
    const pad = () => StyleSheet.flatten(v.getByLabelText("Settings").props.contentContainerStyle).paddingHorizontal;
    expect(pad()).toBe(16);
    await act(async () => size(1280, 800));
    expect(pad()).toBe(270);
    await act(async () => size(800, 1280));
    expect(pad()).toBe(30);
    await act(async () => Dimensions.set(was));
  });

  it.each([
    ["harns", { colors: "harns" }],
    ["Lively", { colors: "lively" }],
    ["E Ink", { colors: "eink" }],
    ["Open agents as a chat", { openAsChat: false }],
    ["New sessions Terminal", { defaultView: "terminal" }],
    ["App font Serif", { appFont: "Serif", chatFont: "default" }],
    ["Chat font JetBrains Mono", { chatFont: "JetBrains Mono", appFont: "Geist" }],
    ["Terminal font JetBrains Mono", { terminalFont: "JetBrains Mono" }],
    ["When an agent needs you", { notifyNeedsYou: false }],
    ["When an agent finishes", { notifyDone: false }],
    ["Stop watching after 10m", { watchIdleStopMin: 10 }],
    ["Watch at most 2h", { watchMaxHours: 2 }],
    ["Today", { statsParts: { today: false } }],
    ["Containers", { statsParts: { containers: true } }],
    ["Models style Ranked bars", { modelsStyle: "bars" }],
    ["Mic in the chat", { voiceInput: false }],
    ["Download on mobile data", { voiceMobileData: true }],
    ["Context bar Health bar", { contextBar: "health" }],
  ] as [string, object][])("%s writes its setting", async (label, expected) => {
    const v = await render(<SettingsScreen />);
    await press(v, label);
    expect(useSettings.getState()).toMatchObject(expected);
  });

  it("says what E Ink does only while it's chosen", async () => {
    const v = await render(<SettingsScreen />);
    expect(v.queryByText(/nothing moves/)).toBeNull();
    await press(v, "E Ink");
    expect(v.getByText("E Ink: black on white, and nothing moves.")).toBeTruthy();
  });

  it("reads in the desktop's order: General, Tree, Stats, Chat, then what only the phone has", async () => {
    const v = await render(<SettingsScreen />);
    const text = (n: any): string => (typeof n === "string" ? n : (n.children ?? []).map(text).join(""));
    const headers: string[] = [];
    const visit = (n: any) => { if (!n || typeof n === "string") return; if (n.props?.accessibilityRole === "header") headers.push(text(n)); else (n.children ?? []).forEach(visit); };
    visit(v.toJSON());
    expect(headers).toEqual(["General", "Colours", "Fonts", "Tree", "Stats", "Chat", "Voice input", "Speech to text", "Terminal", "Notifications", "Voice assistant", "Machines", "About"]);
    const labels = ["harns", "App font Geist", "Chat font Default", "Terminal font Geist Mono", "Context bar Fill", "Today", "Limits", "Activity", "Models", "Models style Column", "Machines", "Containers", "This week by harness", "Open agents as a chat", "New sessions Chat", "Mic in the chat"];
    const drawn = JSON.stringify(v.toJSON());
    const at = labels.map((l) => drawn.indexOf(`"accessibilityLabel":"${l}"`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(v.queryByLabelText("Show token usage")).toBeNull();
  });

  it("Stats lists every part with touch-friendly hints, and dims Models style while Models is off", async () => {
    const v = await render(<SettingsScreen />);
    expect(v.getByText(/tap one for when it resets/i)).toBeTruthy();
    expect(v.queryByText(/tooltip/i)).toBeNull();
    expect(v.getByLabelText("Today").props.accessibilityState.checked).toBe(true);
    expect(v.getByLabelText("Containers").props.accessibilityState.checked).toBe(false);
    expect(v.getByLabelText("This week by harness").props.accessibilityState.checked).toBe(false);

    await press(v, "Models");
    expect(useSettings.getState().statsParts).toEqual({ models: false });
    const bars = v.getByLabelText("Models style Ranked bars");
    expect(bars.props.accessibilityState.disabled).toBe(true);
    await press(v, "Models style Ranked bars");
    expect(useSettings.getState().modelsStyle).toBe("column");
  });

  it("each font card is set in its own font, the chat's Default in the app font", async () => {
    useSettings.getState().update({ appFont: "Serif" });
    const v = await render(<SettingsScreen />);
    const sample = (card: string) => StyleSheet.flatten(within(v.getByLabelText(card)).getByText(/Readable|git status/).props.style).fontFamily;
    expect(sample("App font JetBrains Mono")).toBe("JetBrainsMono_400Regular");
    expect(sample("Chat font Default")).toBe("serif");
    expect(sample("Chat font Geist")).toBe("Geist_400Regular");
    expect(sample("Terminal font JetBrains Mono")).toBe("JetBrainsMono_400Regular");
  });

  it("new sessions' view is greyed and can't change while agents don't open as a chat", async () => {
    const v = await render(<SettingsScreen />);
    await press(v, "Open agents as a chat");
    const terminal = v.getByLabelText("New sessions Terminal");
    expect(terminal.props.accessibilityState.disabled).toBe(true);
    await press(v, "New sessions Terminal");
    expect(useSettings.getState().defaultView).toBe("chat");
  });

  it("the chosen colours card is checked", async () => {
    useSettings.getState().update({ colors: "lively" });
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Lively").props.accessibilityState.selected).toBe(true);
    expect(v.getByLabelText("Monochrome").props.accessibilityState.selected).toBe(false);
  });

  it("offers the notification and background prompts only while one is missing (found on the S24)", async () => {
    perms.watchPermissionsGranted.mockResolvedValue(true);
    const granted = await render(<SettingsScreen />);
    await act(async () => {});
    expect(granted.queryByLabelText("Allow notifications and background")).toBeNull();
    await granted.unmount();
    perms.watchPermissionsGranted.mockResolvedValue(false);
    const missing = await render(<SettingsScreen />);
    await act(async () => {});
    expect(await missing.findByLabelText("Allow notifications and background")).toBeTruthy();
    perms.watchPermissionsGranted.mockResolvedValue(true);
  });

  it("opens the key bar editor from Settings › Terminal on phones and tablets", async () => {
    const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const phone = { width: 412, height: 915, scale: 2, fontScale: 1 };
    Dimensions.set({ window: phone, screen: phone });
    (router.push as jest.Mock).mockClear();
    useUi.setState({ panel: null });
    const v = await render(<SettingsScreen />);
    expect(v.getByText(/Also: long-press the key bar/)).toBeTruthy();
    await press(v, "Key bar");
    expect(router.push).toHaveBeenCalledWith("/terminal-keys");

    (router.push as jest.Mock).mockClear();
    const tablet = { width: 1280, height: 800, scale: 2, fontScale: 1 };
    await act(async () => Dimensions.set({ window: tablet, screen: tablet }));
    await press(v, "Key bar");
    expect(router.push).not.toHaveBeenCalled();
    expect(useUi.getState().panel).toEqual({ kind: "terminal-keys" });
    await act(async () => Dimensions.set(was));
  });
});
