import { act, fireEvent, render } from "@testing-library/react-native";
import { useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { SettingsScreen } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));
const perms = jest.requireMock("@/services/watch-permissions");

beforeEach(() => useSettings.getState().update({ ...DEFAULT_SETTINGS }));
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings", () => {
  it.each([
    ["harns", { colors: "harns" }],
    ["Lively", { colors: "lively" }],
    ["Open agents as a chat", { openAsChat: false }],
    ["Default view Terminal", { defaultView: "terminal" }],
    ["Animated background", { animatedBackground: false }],
    ["Terminal font JetBrains Mono", { terminalFont: "JetBrains Mono" }],
    ["When an agent needs you", { notifyNeedsYou: false }],
    ["When an agent finishes", { notifyDone: true }],
    ["Stop watching after 10m", { watchIdleStopMin: 10 }],
    ["Watch at most 2h", { watchMaxHours: 2 }],
    ["Usage under the tree", { usagePlace: "off" }],
  ] as [string, object][])("%s writes its setting", async (label, expected) => {
    const v = await render(<SettingsScreen />);
    await press(v, label);
    expect(useSettings.getState()).toMatchObject(expected);
  });

  it("default view is greyed and can't change while agents don't open as a chat", async () => {
    const v = await render(<SettingsScreen />);
    await press(v, "Open agents as a chat");
    const terminal = v.getByLabelText("Default view Terminal");
    expect(terminal.props.accessibilityState.disabled).toBe(true);
    await press(v, "Default view Terminal");
    expect(useSettings.getState().defaultView).toBe("chat");
  });

  it("picking a scene turns the animated background on", async () => {
    useSettings.getState().update({ animatedBackground: false });
    const v = await render(<SettingsScreen />);
    await press(v, "Night sky");
    expect(useSettings.getState()).toMatchObject({ scene: "sky", animatedBackground: true });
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
    granted.unmount();
    perms.watchPermissionsGranted.mockResolvedValue(false);
    const missing = await render(<SettingsScreen />);
    await act(async () => {});
    expect(await missing.findByLabelText("Allow notifications and background")).toBeTruthy();
    perms.watchPermissionsGranted.mockResolvedValue(true);
  });
});
