import { act, fireEvent, render, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { HarnsBridge } from "harns-bridge";
import { Dimensions, StyleSheet } from "react-native";
import { RoarVoice, installRoarMock, modelOf, readyModel, uninstallRoarMock, withReady } from "roar/testing";
import { useMachines, useSettings, useUi } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { ChatPane } from "@/ui/panes";
import { ThemeProvider, themeFor } from "@/ui/theme";
import { SETTINGS_SECTIONS, resetSettingsStatusStores, sectionSubtitle, type SettingsSectionId } from "./settings-sections";
import { SettingsMenuScreen, SettingsRail, SettingsSectionScreen } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("@/services/watch-permissions", () => ({
  askWatchPermissions: jest.fn(async () => {}),
  watchPermissionsGranted: jest.fn(async () => true),
  watchPermissionsStatus: jest.fn(async () => ({ notifications: true, battery: true })),
}));
const perms = jest.requireMock("@/services/watch-permissions");
const bridge = HarnsBridge as jest.Mocked<typeof HarnsBridge>;

const A = "a1".repeat(32);
const B = "b2".repeat(32);

beforeEach(() => {
  jest.clearAllMocks();
  resetSettingsStatusStores();
  installRoarMock();
  RoarVoice.npuSupported.mockReturnValue(false);
  RoarVoice.modelState.mockImplementation(withReady("whisper"));
  perms.watchPermissionsGranted.mockResolvedValue(true);
  perms.watchPermissionsStatus.mockResolvedValue({ notifications: true, battery: true });
  bridge.access.mockReturnValue({ installed: null, pinned: null });
  useSettings.getState().update({ ...DEFAULT_SETTINGS });
  useMachines.setState({ machines: [{ id: "m1", name: "hilltop" } as any, { id: "m2", name: "hilltop-compute" } as any], states: {} });
  useUi.setState({ settingsSection: "general", panel: null });
});
afterEach(() => uninstallRoarMock());

const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));
const flat = (el: any) => StyleSheet.flatten(el.props.style);
const headersIn = (v: any) => {
  const text = (n: any): string => (typeof n === "string" ? n : (n.children ?? []).map(text).join(""));
  const out: string[] = [];
  const visit = (n: any) => {
    if (!n || typeof n === "string") return;
    if (n.props?.accessibilityRole === "header") out.push(text(n));
    else (n.children ?? []).forEach(visit);
  };
  visit(v.toJSON());
  return out;
};

describe("Settings", () => {
  it("is one centred column in a wide window, and keeps its gutters on a phone", async () => {
    const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const size = (width: number, height: number) => { const d = { width, height, scale: 2, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
    try {
      size(412, 915);
      const v = await render(<SettingsSectionScreen section="general" />);
      const pad = () => StyleSheet.flatten(v.getByLabelText("Settings").props.contentContainerStyle).paddingHorizontal;
      expect(pad()).toBe(16);
      await act(async () => size(1280, 800));
      expect(pad()).toBe(270);
      await act(async () => size(800, 1280));
      expect(pad()).toBe(30);
    } finally {
      await act(async () => Dimensions.set(was));
    }
  });

  it.each([
    ["general", "harns", { colors: "harns" }],
    ["general", "Lively", { colors: "lively" }],
    ["general", "E Ink", { colors: "eink" }],
    ["chat", "Open agents as a chat", { openAsChat: false }],
    ["chat", "New sessions Terminal", { defaultView: "terminal" }],
    ["general", "App font Serif", { appFont: "Serif", chatFont: "default" }],
    ["chat", "Chat font JetBrains Mono", { chatFont: "JetBrains Mono", appFont: "Geist" }],
    ["chat", "Terminal font JetBrains Mono", { terminalFont: "JetBrains Mono" }],
    ["notifications", "When an agent needs you", { notifyNeedsYou: false }],
    ["notifications", "When an agent finishes", { notifyDone: false }],
    ["notifications", "Stop watching after 10m", { watchIdleStopMin: 10 }],
    ["notifications", "Watch at most 2h", { watchMaxHours: 2 }],
    ["stats", "Today", { statsParts: { today: false } }],
    ["stats", "Containers", { statsParts: { containers: true } }],
    ["stats", "Models style Ranked bars", { modelsStyle: "bars" }],
    ["voice-input", "Mic in the chat", { voiceInput: false }],
    ["voice-input", "Download on mobile data", { voiceMobileData: true }],
    ["general", "Context bar Health bar", { contextBar: "health" }],
    ["general", "Show agents on folded machines", { foldedAgents: false }],
  ] as [SettingsSectionId, string, object][])("%s › %s writes its setting", async (section, label, expected) => {
    const v = await render(<SettingsSectionScreen section={section} />);
    await press(v, label);
    expect(useSettings.getState()).toMatchObject(expected);
  });

  it("says what E Ink does only while it's chosen", async () => {
    const v = await render(<SettingsSectionScreen section="general" />);
    expect(v.queryByText(/nothing moves/)).toBeNull();
    await press(v, "E Ink");
    expect(v.getByText("E Ink: black on white, and nothing moves.")).toBeTruthy();
  });

  it("lists all eight sections in order on the menu with names, icons, subtitles, and chevrons", async () => {
    const v = await render(<SettingsMenuScreen />);
    const names = SETTINGS_SECTIONS.map((s) => s.name);
    expect(names).toEqual([
      "General",
      "Chat & terminal",
      "Voice input",
      "Stats",
      "Notifications",
      "Voice assistant",
      "Machines",
      "About",
    ]);
    const drawn = JSON.stringify(v.toJSON());
    const at = names.map((n) => drawn.indexOf(`"accessibilityLabel":"${n}"`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(v.getByText("Colours, app font, context bar")).toBeTruthy();
    expect(v.getByText("How agents open, fonts, key bar")).toBeTruthy();
    expect(v.getByText("Mic, speech to text models")).toBeTruthy();
    expect(v.getByText("Parts shown, Models style")).toBeTruthy();
    expect(v.getByText("When to notify, watching in the background")).toBeTruthy();
    expect(v.getByText("Hoxus voice control")).toBeTruthy();
    expect(v.getByText("hilltop, hilltop-compute")).toBeTruthy();
    expect(v.getByText(/^harns /)).toBeTruthy();
    expect(v.getAllByLabelText("icon chevron-right")).toHaveLength(8);
    expect(v.getByLabelText("icon bell")).toBeTruthy();
    expect(v.getByLabelText("icon audio-lines")).toBeTruthy();
    expect(v.getByLabelText("General").props.accessibilityHint).toBe("Colours, app font, context bar");
    expect(v.getByLabelText("icon info")).toBeTruthy();

    await press(v, "Voice assistant");
    expect(useUi.getState().settingsSection).toBe("voice-assistant");
    expect(router.push).toHaveBeenCalledWith({ pathname: "/settings/[section]", params: { section: "voice-assistant" } });
  });

  it("keeps the expected group order inside General, Chat & terminal, Stats, and Notifications", async () => {
    const general = await render(<SettingsSectionScreen section="general" />);
    expect(headersIn(general)).toEqual(["General", "Colours", "Font", "Context bar", "Machine tree"]);
    expect(general.queryByLabelText("Show token usage")).toBeNull();
    await general.unmount();

    const chat = await render(<SettingsSectionScreen section="chat" />);
    expect(headersIn(chat)).toEqual(["Chat & terminal", "Opening an agent", "Chat", "Terminal"]);
    await chat.unmount();

    const stats = await render(<SettingsSectionScreen section="stats" />);
    expect(headersIn(stats)).toEqual(["Stats", "Parts"]);
    const labels = ["Today", "Limits", "Activity", "Models", "Models style Column", "Machines", "Containers", "This week by harness"];
    const drawn = JSON.stringify(stats.toJSON());
    const at = labels.map((l) => drawn.indexOf(`"accessibilityLabel":"${l}"`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    await stats.unmount();

    perms.watchPermissionsStatus.mockResolvedValue({ notifications: false, battery: true });
    const notif = await render(<SettingsSectionScreen section="notifications" />);
    await act(async () => {});
    expect(headersIn(notif)).toEqual(["Notifications", "Notify me", "Watching in the background"]);
    const nJson = JSON.stringify(notif.toJSON());
    expect(nJson.indexOf("Android isn't allowing notifications")).toBeLessThan(nJson.indexOf('"Notify me"'));
    expect(nJson.indexOf('"Notify me"')).toBeLessThan(nJson.indexOf('"Watching in the background"'));
  });

  it("Stats lists every part with touch-friendly hints, and dims Models style while Models is off", async () => {
    const v = await render(<SettingsSectionScreen section="stats" />);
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
    const v = await render(<SettingsSectionScreen section="general" />);
    const sample = (card: string) => StyleSheet.flatten(within(v.getByLabelText(card)).getByText(/Readable|git status/).props.style).fontFamily;
    expect(sample("App font JetBrains Mono")).toBe("JetBrainsMono_400Regular");
    expect(v.queryByLabelText("Chat font Default")).toBeNull();
    expect(v.queryByLabelText("Terminal font JetBrains Mono")).toBeNull();
    await v.unmount();
    const c = await render(<SettingsSectionScreen section="chat" />);
    const sampleIn = (card: string) => StyleSheet.flatten(within(c.getByLabelText(card)).getByText(/Readable|git status/).props.style).fontFamily;
    expect(sampleIn("Chat font Default")).toBe("serif");
    expect(sampleIn("Chat font Geist")).toBe("Geist_400Regular");
    expect(sampleIn("Terminal font JetBrains Mono")).toBe("JetBrainsMono_400Regular");
  });

  it("lays out Colours cards 4 across at >= 480 dp pane width (including landscape phone) and 2 x 2 below", async () => {
    const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const size = (width: number, height: number) => { const d = { width, height, scale: 2, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
    try {
      size(412, 915);
      const narrow = await render(<SettingsSectionScreen section="general" />);
      expect(flat(narrow.getByTestId("colours-cards")).flexWrap).toBe("wrap");
      expect(flat(narrow.getByLabelText("harns")).flexBasis).toBe("45%");
      await narrow.unmount();

      size(915, 412);
      const landscape = await render(<SettingsSectionScreen section="general" />);
      expect(flat(landscape.getByTestId("colours-cards")).flexWrap).toBe("nowrap");
      expect(flat(landscape.getByLabelText("harns")).flex).toBe(1);
      await landscape.unmount();

      const paneNarrow = await render(
        <ChatPane.Provider value={{ width: 479, right: 0 }}>
          <SettingsSectionScreen section="general" mode="tablet" />
        </ChatPane.Provider>,
      );
      expect(flat(paneNarrow.getByTestId("colours-cards")).flexWrap).toBe("wrap");
      await paneNarrow.unmount();

      const wide = await render(
        <ChatPane.Provider value={{ width: 480, right: 0 }}>
          <SettingsSectionScreen section="general" mode="tablet" />
        </ChatPane.Provider>,
      );
      expect(flat(wide.getByTestId("colours-cards")).flexWrap).toBe("nowrap");
      expect(flat(wide.getByLabelText("harns")).flex).toBe(1);
      await wide.unmount();
    } finally {
      await act(async () => Dimensions.set(was));
    }
  });

  it("new sessions' view is greyed and can't change while agents don't open as a chat", async () => {
    const v = await render(<SettingsSectionScreen section="chat" />);
    await press(v, "Open agents as a chat");
    const terminal = v.getByLabelText("New sessions Terminal");
    expect(terminal.props.accessibilityState.disabled).toBe(true);
    await press(v, "New sessions Terminal");
    expect(useSettings.getState().defaultView).toBe("chat");
  });

  it("the chosen colours card is checked", async () => {
    useSettings.getState().update({ colors: "lively" });
    const v = await render(<SettingsSectionScreen section="general" />);
    expect(v.getByLabelText("Lively").props.accessibilityState.selected).toBe(true);
    expect(v.getByLabelText("Monochrome").props.accessibilityState.selected).toBe(false);
  });

  it("offers the notification and background prompts only while one is missing (found on the S24)", async () => {
    perms.watchPermissionsStatus.mockResolvedValue({ notifications: true, battery: true });
    const granted = await render(<SettingsSectionScreen section="notifications" />);
    await act(async () => {});
    expect(granted.queryByLabelText("Allow notifications and background")).toBeNull();
    await granted.unmount();

    perms.watchPermissionsStatus.mockResolvedValue({ notifications: false, battery: true });
    const missingNotif = await render(<SettingsSectionScreen section="notifications" />);
    await act(async () => {});
    expect(await missingNotif.findByLabelText("Allow notifications and background")).toBeTruthy();
    expect(missingNotif.getByText("Android isn't allowing notifications")).toBeTruthy();
    expect(missingNotif.getByText("Nothing below can reach you until it does")).toBeTruthy();
    await missingNotif.unmount();

    perms.watchPermissionsStatus.mockResolvedValue({ notifications: true, battery: false });
    const missingBattery = await render(<SettingsSectionScreen section="notifications" />);
    await act(async () => {});
    expect(await missingBattery.findByLabelText("Allow notifications and background")).toBeTruthy();
    expect(missingBattery.getByText("Android can pause background watching")).toBeTruthy();
    expect(missingBattery.getByText("Battery optimisation can stop alerts when harns is closed")).toBeTruthy();
    perms.watchPermissionsStatus.mockResolvedValue({ notifications: true, battery: true });
  });

  it("opens the key bar editor from Chat & terminal › Terminal on phones and tablets", async () => {
    const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const phone = { width: 412, height: 915, scale: 2, fontScale: 1 };
    try {
      Dimensions.set({ window: phone, screen: phone });
      (router.push as jest.Mock).mockClear();
      useUi.setState({ panel: null });
      const v = await render(<SettingsSectionScreen section="chat" />);
      expect(v.getByText(/Also: long-press the key bar/)).toBeTruthy();
      await press(v, "Key bar");
      expect(router.push).toHaveBeenCalledWith("/terminal-keys");

      (router.push as jest.Mock).mockClear();
      const tablet = { width: 1280, height: 800, scale: 2, fontScale: 1 };
      await act(async () => Dimensions.set({ window: tablet, screen: tablet }));
      await press(v, "Key bar");
      expect(router.push).not.toHaveBeenCalled();
      expect(useUi.getState().panel).toEqual({ kind: "terminal-keys" });
    } finally {
      await act(async () => Dimensions.set(was));
    }
  });

  it("computes every subtitle and attention ring rule from NOTES.md", () => {
    const baseModels = {
      whisper: readyModel("whisper"),
      whisperSmall: modelOf("whisperSmall"),
      nano: modelOf("nano"),
      cohere2b: modelOf("cohere2b"),
    };
    const base = {
      notificationsStatus: { notifications: true, battery: true },
      voiceInput: true,
      voiceEngine: "whisper" as const,
      npu: false,
      models: baseModels,
      hoxusAccess: { installed: null, pinned: null },
      machines: [{ name: "hilltop" }, { name: "hilltop-compute" }],
      version: "1.4.0",
    };
    const byId = (id: SettingsSectionId) => SETTINGS_SECTIONS.find((s) => s.id === id)!;

    expect(sectionSubtitle(byId("notifications"), { ...base, notificationsStatus: { notifications: false, battery: true } })).toEqual({
      line: "Android isn't allowing notifications",
      warn: true,
    });
    expect(sectionSubtitle(byId("notifications"), { ...base, notificationsStatus: { notifications: true, battery: false } })).toEqual({
      line: "Android can pause background watching",
      warn: true,
    });
    expect(sectionSubtitle(byId("notifications"), base)).toEqual({
      line: "When to notify, watching in the background",
      warn: false,
    });

    expect(sectionSubtitle(byId("voice-input"), { ...base, models: { ...baseModels, whisper: modelOf("whisper", { status: "absent" }) } })).toEqual({
      line: "Whisper isn't downloaded yet",
      warn: false,
    });
    expect(sectionSubtitle(byId("voice-input"), { ...base, models: { ...baseModels, whisper: modelOf("whisper", { status: "downloading", percent: 42 }) } })).toEqual({
      line: "Downloading Whisper, 42%",
      warn: false,
    });
    expect(sectionSubtitle(byId("voice-input"), { ...base, models: { ...baseModels, whisper: modelOf("whisper", { status: "waiting" }) } })).toEqual({
      line: "Whisper is waiting for Wi-Fi",
      warn: false,
    });
    expect(sectionSubtitle(byId("voice-input"), { ...base, models: { ...baseModels, whisper: modelOf("whisper", { status: "paused", percent: 30 }) } })).toEqual({
      line: "Whisper download is paused",
      warn: true,
    });
    expect(sectionSubtitle(byId("voice-input"), { ...base, models: { ...baseModels, whisper: modelOf("whisper", { status: "failed", problem: "connection" }) } })).toEqual({
      line: "Whisper download stopped",
      warn: true,
    });
    expect(sectionSubtitle(byId("voice-input"), { ...base, voiceInput: false, models: { ...baseModels, whisper: modelOf("whisper", { status: "failed" }) } })).toEqual({
      line: "Mic, speech to text models",
      warn: false,
    });

    expect(sectionSubtitle(byId("voice-assistant"), { ...base, hoxusAccess: { installed: B, pinned: A } })).toEqual({
      line: "Hoxus is signed with another key",
      warn: true,
    });
    expect(sectionSubtitle(byId("machines"), { ...base, machines: [] })).toEqual({
      line: "No machines yet",
      warn: false,
    });
    expect(sectionSubtitle(byId("machines"), base)).toEqual({
      line: "hilltop, hilltop-compute",
      warn: false,
    });
    expect(sectionSubtitle(byId("about"), base)).toEqual({
      line: "harns 1.4.0",
      warn: false,
    });
  });

  it("shows blocked lines and attention rings on the menu for broken states only", async () => {
    perms.watchPermissionsStatus.mockResolvedValue({ notifications: false, battery: true });
    RoarVoice.modelState.mockImplementation((m) => (m === "whisper" ? modelOf(m, { status: "downloading", percent: 42 }) : modelOf(m)));
    bridge.access.mockReturnValue({ installed: B, pinned: A });
    useMachines.setState({ machines: [] });

    const v = await render(<SettingsMenuScreen />);
    await act(async () => {});
    const t = themeFor("mono");
    expect(v.getByText("Android isn't allowing notifications")).toBeTruthy();
    expect(flat(v.getByText("Android isn't allowing notifications")).color).toBe(t.c.blocked);
    expect(v.getByLabelText("Notifications, Android isn't allowing notifications")).toBeTruthy();
    expect(v.getByTestId("attention-notifications", { includeHiddenElements: true })).toBeTruthy();

    expect(v.getByText("Downloading Whisper, 42%")).toBeTruthy();
    expect(flat(v.getByText("Downloading Whisper, 42%")).color).toBe(t.c.idle);
    expect(v.getByLabelText("Voice input")).toBeTruthy();
    expect(v.queryByTestId("attention-voice-input", { includeHiddenElements: true })).toBeNull();

    expect(v.getByText("Hoxus is signed with another key")).toBeTruthy();
    expect(v.getByLabelText("Voice assistant, Hoxus is signed with another key")).toBeTruthy();
    expect(v.getByTestId("attention-voice-assistant", { includeHiddenElements: true })).toBeTruthy();

    expect(v.getByText("No machines yet")).toBeTruthy();
    expect(v.getByLabelText("Machines")).toBeTruthy();
    expect(v.queryByTestId("attention-machines", { includeHiddenElements: true })).toBeNull();
  });

  it("shares Hoxus access state between the tablet rail and Voice assistant section", async () => {
    bridge.access.mockReturnValue({ installed: B, pinned: A });
    bridge.revoke.mockReturnValue({ installed: B, pinned: null });
    const v = await render(
      <>
        <SettingsRail section="voice-assistant" onSelect={jest.fn()} onClose={jest.fn()} />
        <SettingsSectionScreen section="voice-assistant" mode="tablet" />
      </>,
    );
    await act(async () => {});
    expect(v.getByLabelText("Voice assistant, Hoxus is signed with another key")).toBeTruthy();
    expect(v.getByTestId("attention-voice-assistant", { includeHiddenElements: true })).toBeTruthy();
    await press(v, "Allow Hoxus voice control");
    expect(v.getByLabelText("Voice assistant")).toBeTruthy();
    expect(v.queryByTestId("attention-voice-assistant", { includeHiddenElements: true })).toBeNull();
  });

  it("uses E Ink outline with no fill on SettingsRail and no press fill on SettingsMenuScreen", async () => {
    const t = themeFor("eink");
    const rail = await render(
      <ThemeProvider name="eink">
        <SettingsRail section="stats" onSelect={jest.fn()} onClose={jest.fn()} />
      </ThemeProvider>,
    );
    const selected = rail.getByLabelText("Stats");
    const selectedStyle = flat(selected.props.style ? selected : { props: { style: undefined } });
    expect(selectedStyle.borderColor).toBe(t.c.foreground);
    expect(selectedStyle.borderWidth).toBe(1.5);
    expect(selectedStyle.backgroundColor).toBeUndefined();
    await rail.unmount();

    const menu = await render(
      <ThemeProvider name="eink">
        <SettingsMenuScreen />
      </ThemeProvider>,
    );
    const row = menu.getByLabelText("General");
    expect(flat(row).backgroundColor).toBeUndefined();
    await act(async () => { await fireEvent(row, "pressIn"); });
    expect(flat(row).backgroundColor).toBeUndefined();
    await menu.unmount();
  });
});
