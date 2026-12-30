import { act, fireEvent, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { HarnsKeys } from "harns-keys";
import { renderRouter } from "expo-router/testing-library";
import path from "path";
import { BackHandler, Dimensions, StyleSheet } from "react-native";
import { refreshUsage } from "@/services/usage-controller";
import { pressed } from "@/services/keys";
import { links } from "@/services/links";
import { openAgent } from "@/services/open-agent";
import { viewing } from "@/services/viewing";
import { useAgentOrder, useMachines, useSettings, useTerminals, useUi } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { usePast } from "@/stores/past";
import { useUsage } from "@/stores/usage";
import { panesFor } from "@/ui/panes";
import { PANEL_MAX_WIDTH } from "@/ui/PaneSheet";

jest.mock("@/services/usage-controller", () => ({ ...jest.requireActual("@/services/usage-controller"), refreshUsage: jest.fn(async () => {}) }));
const mockLive = jest.fn();
jest.mock("@/services/stats-live", () => ({
  useAgentCounts: () => ({ working: 0, blocked: 0 }),
  useMachineRows: (active: boolean) => { mockLive(active); return []; },
  useContainerReads: () => [],
}));
jest.mock("@/ui/terminal/TerminalPane", () => {
  const { View } = jest.requireActual("react-native");
  return { TerminalPane: () => <View testID="terminal" /> };
});

const APP = path.join(__dirname, "app");
const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
const size = (width: number, height: number) => { const d = { width, height, scale: 2, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
const turn = (width: number, height: number) => act(async () => { size(width, height); });
const agent = (address: string, title: string, created_ms: number) => ({ address, created_ms, state: "live", status: { state: "idle" }, title, cwd: "/srv/work/ripple", foreground: { argv: ["claude"], name: "claude", cwd: "/srv/work/ripple" }, labels: {} });
const open = async (url: string) => { const v = await renderRouter(APP, { initialUrl: url }); await v.findAllByLabelText(/./); return v; };
const tabs = (v: any) => v.queryAllByLabelText(/, tab, /).map((x: any) => x.props.accessibilityLabel.split(",")[0]);
const ALL = ["Machines", "Stats", "Past", "Settings"];
const foot = (v: any) => within(v.getByTestId("sidebar-foot")).getAllByRole("button").map((x: any) => x.props.accessibilityLabel);
const list = (v: any) => within(v.getByTestId("list-pane"));
const chat = (v: any) => within(v.getByTestId("chat-pane"));
const flat = (el: any) => StyleSheet.flatten(el.props.style);
const panOf = (node: any) => {
  let cur = node;
  while (cur && !cur.props?.__pan) cur = cur.parent;
  return cur?.props?.__pan;
};
const hold = async (node: any) => {
  const pan = panOf(node);
  await act(async () => {
    pan.onActivate?.();
    pan.onUpdate?.({ translationX: 0, translationY: 2, absoluteY: 100 });
    pan.onDeactivate({ translationX: 0, translationY: 2, velocityY: 0, canceled: false });
  });
};
const LANDSCAPE = [1280, 800] as const, PORTRAIT = [800, 1280] as const, PHONE = [412, 915] as const;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(links, "start").mockImplementation(() => {});
  useSettings.getState().update({ ...DEFAULT_SETTINGS });
  useUsage.setState({ at: null } as any);
  useUi.setState({ selected: undefined, shows: 0, middle: null, settingsSection: "general", panel: null, past: false, alone: false, folded: {} });
  useMachines.setState({ machines: [{ id: "m1", name: "hilltop-compute" } as any], states: { m1: { state: "connected" } } });
  useTerminals.setState({ byMachine: { m1: { terminals: { t7: agent("t7", "Fix the login", 1), t8: agent("t8", "Write the docs", 2) } } } } as any);
});
afterAll(() => { Dimensions.set(was); });

describe("a tablet's panes", () => {
  it.each([
    [1280, 800, { list: 320, chat: 640, stats: 320 }],
    [1472, 920, { list: 340, chat: 792, stats: 340 }],
    [1000, 660, { list: 300, chat: 400, stats: 300 }],
    [999, 660, { list: 300, chat: 699, stats: 0 }], // no room for Stats: it opens in the middle
    [800, 1280, { list: 300, chat: 500, stats: 0 }],
    [600, 960, { list: 240, chat: 360, stats: 0 }],
    [915, 412, null],
    [412, 915, null],
    [420, 800, null], // a narrow split screen on a tablet
  ])("%i x %i", (w, h, panes) => { expect(panesFor(w, h)).toEqual(panes); });

  it("on its side: machines, a place for the chat, and Stats live and refreshed, with no tab bar", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    expect(within(v.getByTestId("list-pane")).getByLabelText("machine hilltop-compute")).toBeTruthy();
    expect(chat(v).getByText("Pick an agent")).toBeTruthy();
    expect(within(v.getByTestId("stats-pane")).getByLabelText("Stats parts")).toBeTruthy();
    expect(tabs(v)).toEqual([]);
    expect(foot(v)).toEqual(["Past sessions", "Settings"]);
    expect(refreshUsage).toHaveBeenCalledTimes(1);
    expect(mockLive).toHaveBeenLastCalledWith(true);
  }, 20_000);

  it("a tap on an agent fills the middle, in place, and marks it on the list", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    await fireEvent.press(v.getByText("Fix the login"));
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByText("Fix the login")).toBeTruthy();
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    expect(chat(v).queryByLabelText("Back")).toBeNull();
    expect(useUi.getState().selected).toBe("m1/t7");
    expect(viewing.get()).toBe("m1/t7");
    await fireEvent.press(within(v.getByTestId("list-pane")).getByText("Write the docs"));
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(chat(v).queryByText("Fix the login")).toBeNull();
    expect(viewing.get()).toBe("m1/t8");
  }, 20_000);

  it("the chat's column is the pane's, and its menu opens over the pane, not over Stats", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    expect(flat(chat(v).getByTestId("composer")).paddingHorizontal).toBe(16);
    await fireEvent.press(chat(v).getByLabelText("More"));
    const menu = v.getAllByLabelText("More").find((x: any) => flat(x)?.position === "absolute");
    expect(flat(menu).right).toBe(330);
    await turn(2000, 1200);
    expect(flat(chat(v).getByTestId("composer")).paddingHorizontal).toBe(290);
  }, 20_000);

  it("turning it keeps the chat and what's typed; Stats and its row change places", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await fireEvent.changeText(v.getByLabelText("Message"), "half a thought");
    await turn(...PORTRAIT);
    expect(v.queryByTestId("stats-pane")).toBeNull();
    expect(v.getByTestId("list-pane")).toBeTruthy();
    expect(v.getByLabelText("Message").props.value).toBe("half a thought");
    expect(foot(v)).toEqual(["Stats", "Past sessions", "Settings"]);
    await turn(...LANDSCAPE);
    expect(v.getByTestId("stats-pane")).toBeTruthy();
    expect(v.getByLabelText("Message").props.value).toBe("half a thought");
    expect(foot(v)).toEqual(["Past sessions", "Settings"]);
  }, 20_000);

  it("upright, Stats opens in the middle, and turned on its side it's in its pane and the chat is back", async () => {
    size(...PORTRAIT);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await fireEvent.press(v.getByLabelText("Stats"));
    expect(chat(v).getByLabelText("Stats parts")).toBeTruthy();
    expect(list(v).getByLabelText("Stats").props.accessibilityState.selected).toBe(true);
    expect(list(v).getByLabelText("agent Fix the login").props.accessibilityState.selected).toBe(false);
    await turn(...LANDSCAPE);
    expect(within(v.getByTestId("stats-pane")).getByLabelText("Stats parts")).toBeTruthy();
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    expect(useUi.getState().middle).toBeNull();
  }, 20_000);

  it("Settings rail covers the machines on the left, opens in the middle in its own column, and closing brings machines and chat back", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await fireEvent.changeText(v.getByLabelText("Message"), "half a thought");
    await fireEvent.press(list(v).getByLabelText("Settings"));
    expect(v.getPathname()).toBe("/");
    expect(v.getByTestId("settings-pane")).toBeTruthy();
    expect(v.getByTestId("machines", { includeHiddenElements: true }).props.pointerEvents).toBe("none");
    expect(flat(chat(v).getByLabelText("Settings")).flex).not.toBe(0);
    expect(StyleSheet.flatten(chat(v).getByLabelText("Settings").props.contentContainerStyle).paddingHorizontal).toBe(16);
    expect(viewing.get()).toBeNull();
    await turn(2000, 1200);
    expect(StyleSheet.flatten(chat(v).getByLabelText("Settings").props.contentContainerStyle).paddingHorizontal).toBe(290);
    await fireEvent.press(within(v.getByTestId("settings-pane")).getByLabelText("Close settings"));
    expect(v.queryByTestId("settings-pane")).toBeNull();
    expect(v.getByTestId("machines").props.pointerEvents).toBe("auto");
    expect(chat(v).getByLabelText("Message").props.value).toBe("half a thought");
    expect(viewing.get()).toBe("m1/t7");
  }, 20_000);

  it("tapping sections in the tablet rail switches the middle content and adds no Back steps", async () => {
    size(...LANDSCAPE);
    const added = jest.spyOn(BackHandler, "addEventListener");
    useUi.setState({ selected: "m1/t7", middle: "settings" });
    const v = await open("/");
    const backCalls = added.mock.calls.filter(([ev]) => ev === "hardwareBackPress").length;
    const back = added.mock.calls.filter(([, fn]) => fn.name === "back").at(-1)![1] as () => boolean;
    const rail = within(v.getByTestId("settings-pane"));
    expect(chat(v).getByText("Colours")).toBeTruthy();
    await fireEvent.press(rail.getByLabelText("Stats"));
    expect(chat(v).getByText("Parts")).toBeTruthy();
    expect(rail.getByLabelText("Stats").props.accessibilityState.selected).toBe(true);
    await fireEvent.press(rail.getByLabelText("Voice assistant"));
    expect(chat(v).getByText("Allow Hoxus voice control")).toBeTruthy();
    expect(useUi.getState().settingsSection).toBe("voice-assistant");
    expect(added.mock.calls.filter(([ev]) => ev === "hardwareBackPress").length).toBe(backCalls);

    let took = false;
    await act(async () => { took = back(); });
    expect(took).toBe(true);
    expect(useUi.getState().middle).toBeNull();
    expect(v.queryByTestId("settings-pane")).toBeNull();
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    added.mockRestore();
  }, 20_000);

  it("Ctrl+B does not hide the Settings rail on a tablet", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7", middle: "settings", alone: false });
    const v = await open("/");
    expect(v.getByTestId("settings-pane")).toBeTruthy();
    await act(async () => { pressed("panes"); });
    expect(useUi.getState().alone).toBe(false);
    expect(v.getByTestId("settings-pane")).toBeTruthy();
  }, 20_000);

  it("E Ink tablet rail outlines the selected section without fill", async () => {
    useSettings.getState().update({ colors: "eink" });
    size(...LANDSCAPE);
    useUi.setState({ middle: "settings", settingsSection: "notifications" });
    const v = await open("/");
    const selected = within(v.getByTestId("settings-pane")).getByLabelText(/^Notifications(,|$)/);
    expect(flat(selected).borderWidth).toBe(1.5);
    expect(flat(selected).backgroundColor).toBeUndefined();
  }, 20_000);

  it("Past sessions covers the machines, which stay as they were under it, and closes back to them", async () => {
    size(...LANDSCAPE);
    usePast.setState({ kept: { m1: { at: 1, items: [{ a: "claude", id: "s1", title: "Name the hills", cwd: "/srv/work/ripple", at: Date.now(), machine: "m1" }] } } as any });
    const v = await open("/");
    expect(list(v).getByText("1")).toBeTruthy();
    await fireEvent.press(list(v).getByLabelText("Past sessions"));
    const past = within(v.getByTestId("past-pane"));
    expect(past.getByLabelText("Search sessions")).toBeTruthy();
    expect(v.getByTestId("machines", { includeHiddenElements: true }).props.pointerEvents).toBe("none");
    expect(v.queryByTestId("sidebar-foot")).toBeNull();
    await fireEvent.press(past.getByLabelText("Close past sessions"));
    expect(v.queryByTestId("past-pane")).toBeNull();
    expect(v.getByTestId("sidebar-foot")).toBeTruthy();
  }, 20_000);

  it("a session picked in Past sessions opens in the middle, over Settings too", async () => {
    size(...LANDSCAPE);
    useUi.setState({ middle: "settings", past: true });
    const v = await open("/");
    await act(async () => { openAgent("m1", "t8"); });
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(v.getByTestId("past-pane")).toBeTruthy();
  }, 20_000);

  it("Android's back closes Key bar panel, then Past sessions, then Settings, then is Android's", async () => {
    size(...LANDSCAPE);
    const added = jest.spyOn(BackHandler, "addEventListener");
    useUi.setState({ selected: "m1/t7", middle: "settings", past: true, panel: { kind: "terminal-keys" } });
    const v = await open("/");
    const back = added.mock.calls.filter(([, fn]) => fn.name === "back").at(-1)![1] as () => boolean;
    const press = async () => { let took: any; await act(async () => { took = back(); }); return took; };
    expect(await press()).toBe(true);
    expect(useUi.getState().panel).toBeNull();
    expect(v.getByTestId("past-pane")).toBeTruthy();
    expect(await press()).toBe(true);
    expect(v.queryByTestId("past-pane")).toBeNull();
    expect(v.getByTestId("settings-pane")).toBeTruthy();
    expect(chat(v).getByLabelText("Settings")).toBeTruthy();
    expect(await press()).toBe(true);
    expect(v.queryByTestId("settings-pane")).toBeNull();
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    expect(await press()).toBe(false);
    added.mockRestore();
  }, 20_000);

  it.each([
    ["/settings", "chat-pane", "Settings", "general"],
    ["/settings/voice-assistant", "chat-pane", "Voice assistant settings", "voice-assistant"],
    ["/past", "past-pane", "Search sessions", "general"],
    ["/stats", "stats-pane", "Stats parts", "general"],
  ])("a link to %s opens it in its pane", async (url, pane, label, section) => {
    size(...LANDSCAPE);
    const v = await open(url);
    expect(v.getPathname()).toBe("/");
    expect(within(v.getByTestId(pane)).getByLabelText(label)).toBeTruthy();
    expect(useUi.getState().middle).toBe(url.startsWith("/settings") ? "settings" : null);
    if (url.startsWith("/settings")) expect(useUi.getState().settingsSection).toBe(section);
  }, 20_000);

  it("/settings reopens the last section, and unknown /settings/bogus keeps it", async () => {
    size(...LANDSCAPE);
    useUi.setState({ settingsSection: "notifications", middle: null });
    const v1 = await open("/settings");
    expect(v1.getPathname()).toBe("/");
    expect(chat(v1).getByText("Notify me")).toBeTruthy();
    await v1.unmount();

    useUi.setState({ settingsSection: "stats", middle: null });
    const v2 = await open("/settings/bogus");
    expect(v2.getPathname()).toBe("/");
    expect(useUi.getState().middle).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("stats");
    expect(chat(v2).getByText("Parts")).toBeTruthy();
  }, 20_000);

  it("the terminal toggle works in the pane", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await fireEvent.press(chat(v).getByLabelText("Terminal"));
    expect(chat(v).getByTestId("terminal")).toBeTruthy();
    await fireEvent.press(chat(v).getByLabelText("Chat"));
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
  }, 20_000);

  it("a link to an agent opens it in the pane", async () => {
    size(...LANDSCAPE);
    const v = await open("/agent/m1/t8");
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(router.canDismiss()).toBe(false);
  }, 20_000);

  it("opened over a sheet, it comes to the pane", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    for (const [middle, address, title] of [[null, "t8", "Write the docs"], ["settings", "t7", "Fix the login"]] as const) {
      await act(async () => { useUi.setState({ middle }); });
      await act(async () => { router.push({ pathname: "/attach", params: { machine: "m1", address } }); });
      expect(v.getPathname()).toBe("/attach");
      await act(async () => { openAgent("m1", address, "replace"); });
      expect(v.getPathname()).toBe("/");
      expect(router.canDismiss()).toBe(false);
      expect(chat(v).getByText(title)).toBeTruthy();
    }
  }, 20_000);

  it("under another screen the chat isn't being looked at, and Stats isn't live", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    await open("/");
    await act(async () => { router.push("/connect"); });
    expect(viewing.get()).toBeNull();
    expect(mockLive).toHaveBeenLastCalledWith(false);
    await act(async () => { router.back(); });
    expect(viewing.get()).toBe("m1/t7");
    expect(mockLive).toHaveBeenLastCalledWith(true);
  }, 20_000);

  it("an agent that closes leaves the pane empty", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await act(async () => { useTerminals.setState({ byMachine: { m1: { terminals: { t8: agent("t8", "Write the docs", 2) } } } } as any); });
    expect(chat(v).getByText("Pick an agent")).toBeTruthy();
    expect(v.getPathname()).toBe("/");
  }, 20_000);

  it("works in E Ink", async () => {
    useSettings.getState().update({ colors: "eink" });
    size(...LANDSCAPE);
    const v = await open("/");
    expect(tabs(v)).toEqual([]);
    await fireEvent.press(v.getByText("Fix the login"));
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
  }, 20_000);
});

describe("a phone's window", () => {
  it.each([["upright", 412, 915], ["on its side", 915, 412]])("%s: the machines alone, every tab, and an agent on its own screen", async (_name, w, h) => {
    size(w, h);
    const v = await open("/");
    expect(v.queryByTestId("chat-pane")).toBeNull();
    expect(v.queryByTestId("stats-pane")).toBeNull();
    expect(tabs(v)).toEqual(ALL);
    await fireEvent.press(v.getByText("Fix the login"));
    expect(v.getPathname()).toBe("/agent/m1/t7");
    expect(v.getByLabelText("Back")).toBeTruthy();
    await fireEvent.press(v.getByLabelText("Back"));
    expect(v.getPathname()).toBe("/");
  }, 20_000);

  it("grown to a tablet's it moves the conversation to the pane, and narrowed again back to its own screen", async () => {
    size(...PHONE);
    const v = await open("/");
    await fireEvent.press(v.getByText("Fix the login"));
    await turn(...PORTRAIT);
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByText("Fix the login")).toBeTruthy();
    await turn(420, 800);
    expect(v.getPathname()).toBe("/agent/m1/t7");
    expect(v.getByLabelText("Back")).toBeTruthy();
  }, 20_000);

  it("narrowed with Settings open, it goes on in its open section, Back returns to the list, and grown again in the middle", async () => {
    size(...PORTRAIT);
    useUi.setState({ selected: "m1/t7", middle: "settings", settingsSection: "stats" });
    const v = await open("/");
    await turn(...PHONE);
    expect(v.getPathname()).toBe("/settings/stats");
    expect(tabs(v)).toEqual(ALL);
    expect(useUi.getState().middle).toBeNull();
    expect(useUi.getState().settingsSection).toBe("stats");
    await fireEvent.press(v.getByLabelText("Back"));
    expect(v.getPathname()).toBe("/settings");
    expect(await v.findByText("Colours, app font, context bar")).toBeTruthy();
    await turn(...PORTRAIT);
    expect(v.getPathname()).toBe("/");
    expect(useUi.getState().settingsSection).toBe("stats");
    expect(chat(v).getByText("Parts")).toBeTruthy();
  }, 20_000);

  it("growing from phone /settings/stats to tablet keeps the stats section open", async () => {
    size(...PHONE);
    const v = await open("/settings/stats");
    expect(await v.findByText("Parts")).toBeTruthy();
    await turn(...PORTRAIT);
    expect(v.getPathname()).toBe("/");
    expect(useUi.getState().middle).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("stats");
    expect(chat(v).getByText("Parts")).toBeTruthy();
  }, 20_000);
});

describe("Esc, the swipe and Alt+arrows", () => {
  const key = (k: Parameters<typeof pressed>[0]) => act(async () => { pressed(k); });

  it("in a tablet's pane, back empties it, and with nothing left it stays in harns", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await key("terminal");
    expect(chat(v).getByTestId("terminal")).toBeTruthy();
    await key("chat");
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    await key("escape");
    expect(chat(v).getByText("Pick an agent")).toBeTruthy();
    await key("escape");
    await key("swipe");
    expect(HarnsKeys.back).not.toHaveBeenCalled();
  }, 20_000);

  it("Esc closes Past sessions, then Settings, before it's the chat's", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7", middle: "settings", past: true });
    await open("/");
    await key("escape");
    expect(useUi.getState()).toMatchObject({ past: false, middle: "settings" });
    await key("escape");
    expect(useUi.getState()).toMatchObject({ middle: null, selected: "m1/t7" });
    await key("escape");
    expect(useUi.getState().selected).toBeUndefined();
    expect(HarnsKeys.back).not.toHaveBeenCalled();
  }, 20_000);

  it("Alt+Down and Alt+Up walk the agents in the pane, Settings giving way", async () => {
    size(...LANDSCAPE);
    useAgentOrder.setState({ order: ["m1/t8@2", "m1/t7@1"] });
    useUi.setState({ middle: "settings" });
    const v = await open("/");
    await key("agentDown");
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(list(v).getByLabelText("agent Write the docs").props.accessibilityState.selected).toBe(true);
    await key("agentDown");
    expect(chat(v).getByText("Fix the login")).toBeTruthy();
    await key("agentUp");
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(v.getPathname()).toBe("/");
  }, 20_000);

  it("on a phone they open the agent's screen, in place of the one shown", async () => {
    size(...PHONE);
    useAgentOrder.setState({ order: ["m1/t8@2", "m1/t7@1"] });
    const v = await open("/");
    await key("agentDown");
    expect(v.getPathname()).toBe("/agent/m1/t8");
    await key("agentDown");
    expect(v.getPathname()).toBe("/agent/m1/t7");
    await act(async () => { router.back(); });
    expect(v.getPathname()).toBe("/");
  }, 20_000);

  it("Ctrl+B leaves the chat alone and brings the panes back, as does Android's back, or an empty chat", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await fireEvent.changeText(v.getByLabelText("Message"), "half a thought");
    await key("panes");
    expect(v.queryByTestId("stats-pane")).toBeNull();
    expect(flat(v.getByTestId("list-pane", { includeHiddenElements: true })).width).toBe(0);
    expect(v.getByLabelText("Message").props.value).toBe("half a thought");
    expect(flat(chat(v).getByTestId("composer")).paddingHorizontal).toBe(270);
    await key("panes");
    expect(v.getByTestId("stats-pane")).toBeTruthy();
    expect(flat(v.getByTestId("list-pane")).width).toBe(320);
    await key("panes");
    await key("escape");
    expect(useUi.getState()).toMatchObject({ alone: false, selected: undefined });
    expect(v.getByTestId("stats-pane")).toBeTruthy();
  }, 20_000);

  it("on a phone, back is Android's from an agent's screen, and nothing on the first one", async () => {
    size(...PHONE);
    const v = await open("/");
    await key("escape");
    expect(HarnsKeys.back).not.toHaveBeenCalled();
    await fireEvent.press(v.getByText("Fix the login"));
    await key("swipe");
    expect(HarnsKeys.back).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("Esc stops a working agent and stays; the swipe leaves it working", async () => {
    size(...LANDSCAPE);
    const call = jest.fn(async () => ({}));
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: { t7: { ...agent("t7", "Fix the login", 1), status: { state: "working" } } } } } } as any);
    useUi.setState({ selected: "m1/t7" });
    const v = await open("/");
    await key("escape");
    expect(call).toHaveBeenCalledWith("terminal.interrupt", { terminal: "t7" }, 30_000);
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();
    call.mockClear();
    await key("swipe");
    expect(call).not.toHaveBeenCalledWith("terminal.interrupt", expect.anything(), expect.anything());
    expect(chat(v).getByText("Pick an agent")).toBeTruthy();
    jest.mocked(links.service).mockRestore();
  }, 20_000);
});

describe("long-press details in the middle pane", () => {
  const key = (k: Parameters<typeof pressed>[0]) => act(async () => { pressed(k); });

  beforeEach(() => {
    useMachines.setState({
      machines: [{ id: "m1", name: "hilltop-compute" } as any, { id: "m2", name: "hilltop" } as any],
      states: { m1: { state: "connected" }, m2: { state: "connected" } },
    });
  });

  it("on a landscape tablet, long-pressing a machine or agent opens in the middle pane while list and stats stay visible", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    await hold(list(v).getByLabelText("hilltop-compute"));
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByLabelText("Machine card")).toBeTruthy();
    expect(chat(v).getByText("hilltop-compute")).toBeTruthy();
    expect(flat(chat(v).getByTestId("pane-sheet")).maxWidth).toBe(PANEL_MAX_WIDTH);
    // side panes stay visible and usable
    expect(list(v).getByLabelText("hilltop")).toBeTruthy();
    expect(within(v.getByTestId("stats-pane")).getByLabelText("Stats parts")).toBeTruthy();

    // swapping to another machine works directly from the list pane
    await hold(list(v).getByLabelText("hilltop"));
    expect(chat(v).getByLabelText("Machine card")).toBeTruthy();
    expect(chat(v).getByText("hilltop")).toBeTruthy();
    expect(chat(v).queryByText("hilltop-compute")).toBeNull();

    // swapping to an agent opens agent actions in the middle pane
    await hold(list(v).getByLabelText("agent Fix the login"));
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByLabelText("Agent actions")).toBeTruthy();
    expect(chat(v).getByText("Fix the login")).toBeTruthy();
    expect(chat(v).queryByLabelText("Machine card")).toBeNull();

    // swapping to another agent replaces it in place
    await hold(list(v).getByLabelText("agent Write the docs"));
    expect(chat(v).getByLabelText("Agent actions")).toBeTruthy();
    expect(chat(v).getByText("Write the docs")).toBeTruthy();
    expect(chat(v).queryByText("Fix the login")).toBeNull();
  }, 20_000);

  it("on a portrait tablet (two panes), long-pressing opens in the middle pane too", async () => {
    size(...PORTRAIT);
    const v = await open("/");
    await hold(list(v).getByLabelText("hilltop-compute"));
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByLabelText("Machine card")).toBeTruthy();
    expect(v.queryByTestId("stats-pane")).toBeNull();
    expect(list(v).getByLabelText("agent Fix the login")).toBeTruthy();
  }, 20_000);

  it("dismisses by tapping the scrim, swiping down, pressing Android back, or pressing Esc", async () => {
    size(...LANDSCAPE);
    const added = jest.spyOn(BackHandler, "addEventListener");
    useUi.setState({ selected: "m1/t7", middle: null, past: false });
    const v = await open("/");
    const back = added.mock.calls.filter(([, fn]) => fn.name === "back").at(-1)![1] as () => boolean;

    // scrim tap over chat
    await hold(list(v).getByLabelText("hilltop-compute"));
    expect(chat(v).getByLabelText("Machine card")).toBeTruthy();
    await fireEvent.press(chat(v).getByLabelText("Close machine card"));
    expect(chat(v).queryByLabelText("Machine card")).toBeNull();
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();

    // swipe down
    await hold(list(v).getByLabelText("agent Fix the login"));
    expect(chat(v).getByLabelText("Agent actions")).toBeTruthy();
    await act(async () => {
      const handle = panOf(chat(v).getByTestId("pane-sheet-handle"));
      handle.onActivate();
      handle.onDeactivate({ translationY: 180, velocityY: 600, canceled: false });
    });
    expect(chat(v).queryByLabelText("Agent actions")).toBeNull();

    // Key bar panel over Settings: Android back closes the panel before Settings
    await fireEvent.press(list(v).getByLabelText("Settings"));
    await fireEvent.press(within(v.getByTestId("settings-pane")).getByLabelText("Chat & terminal"));
    await fireEvent.press(chat(v).getByLabelText("Key bar"));
    expect(chat(v).getByLabelText("Close key bar")).toBeTruthy();
    let took = false;
    await act(async () => { took = back(); });
    expect(took).toBe(true);
    expect(chat(v).queryByLabelText("Close key bar")).toBeNull();
    expect(chat(v).getByLabelText("Settings")).toBeTruthy();
    await fireEvent.press(within(v.getByTestId("settings-pane")).getByLabelText("Close settings"));

    // Esc closes the panel without interrupting a working agent underneath
    const call = jest.fn(async () => ({}));
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as any);
    await act(async () => {
      useTerminals.setState({ byMachine: { m1: { terminals: { t7: { ...agent("t7", "Fix the login", 1), status: { state: "working" } }, t8: agent("t8", "Write the docs", 2) } } } } as any);
      useUi.setState({ middle: null, selected: "m1/t7" });
    });
    await hold(list(v).getByLabelText("hilltop-compute"));
    await key("escape");
    expect(chat(v).queryByLabelText("Machine card")).toBeNull();
    expect(call).not.toHaveBeenCalledWith("terminal.interrupt", expect.anything(), expect.anything());
    expect(chat(v).getByLabelText("Conversation")).toBeTruthy();

    added.mockRestore();
    jest.mocked(links.service).mockRestore();
  }, 20_000);

  it("actions inside the middle-pane agent panel act and close the panel without popping the screen", async () => {
    size(...LANDSCAPE);
    const call = jest.fn(async () => ({}));
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as any);
    const v = await open("/");
    await hold(list(v).getByLabelText("agent Write the docs"));
    expect(chat(v).getByLabelText("Agent actions")).toBeTruthy();
    await fireEvent.press(chat(v).getByLabelText("Pin to top"));
    await act(async () => {});
    expect(call).toHaveBeenCalledWith("terminal.label", expect.objectContaining({ terminal: "t8" }));
    expect(chat(v).queryByLabelText("Agent actions")).toBeNull();
    expect(v.getPathname()).toBe("/");

    // Rename saves and closes the panel in place
    await hold(list(v).getByLabelText("agent Write the docs"));
    await fireEvent.press(chat(v).getByLabelText("Rename"));
    await fireEvent.changeText(chat(v).getByLabelText("New name"), "Polish the docs");
    await fireEvent.press(chat(v).getByLabelText("Save name"));
    await act(async () => {});
    expect(call).toHaveBeenCalledWith("terminal.label", expect.objectContaining({ terminal: "t8", labels: { "harns.title": "Polish the docs" } }));
    expect(chat(v).queryByLabelText("Agent actions")).toBeNull();
    expect(v.getPathname()).toBe("/");

    // Open terminal closes the panel and opens the agent in the middle pane
    await hold(list(v).getByLabelText("agent Write the docs"));
    await fireEvent.press(chat(v).getByLabelText("Open terminal"));
    expect(chat(v).queryByLabelText("Agent actions")).toBeNull();
    expect(chat(v).getByTestId("terminal")).toBeTruthy();
    expect(v.getPathname()).toBe("/");
    jest.mocked(links.service).mockRestore();
  }, 20_000);

  it.each([["upright", 412, 915], ["on its side", 915, 412]])("on a phone (%s), long-pressing still opens the native sheet routes", async (_name, w, h) => {
    size(w, h);
    const v = await open("/");
    await hold(v.getByLabelText("hilltop-compute"));
    expect(v.getPathname()).toBe("/machine-card");
    expect(v.getByLabelText("Machine card")).toBeTruthy();
    await act(async () => { router.back(); });
    expect(v.getPathname()).toBe("/");

    await hold(v.getByLabelText("agent Fix the login"));
    expect(v.getPathname()).toBe("/agent-actions");
    expect(v.getByLabelText("Agent actions")).toBeTruthy();
  }, 20_000);

  it("growing from a phone sheet moves it into the middle pane, and narrowing pushes the sheet route", async () => {
    size(...PHONE);
    const v = await open("/");
    await hold(v.getByLabelText("hilltop-compute"));
    expect(v.getPathname()).toBe("/machine-card");
    await turn(...PORTRAIT);
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByLabelText("Machine card")).toBeTruthy();
    await turn(...PHONE);
    expect(v.getPathname()).toBe("/machine-card");
    expect(useUi.getState().panel).toBeNull();

    // same for agent actions
    await act(async () => { router.back(); });
    await hold(v.getByLabelText("agent Fix the login"));
    expect(v.getPathname()).toBe("/agent-actions");
    await turn(...PORTRAIT);
    expect(v.getPathname()).toBe("/");
    expect(chat(v).getByLabelText("Agent actions")).toBeTruthy();
    await turn(...PHONE);
    expect(v.getPathname()).toBe("/agent-actions");
    expect(useUi.getState().panel).toBeNull();
  }, 20_000);
});

describe("folded machines on a tablet", () => {
  const key = (k: Parameters<typeof pressed>[0]) => act(async () => { pressed(k); });
  const terms = {
    t1: { ...agent("t1", "Needs approval", 1), status: { app: "claude-code", state: "blocked" } },
    t1s: { ...agent("t1s", "Helper sub", 2), parent: "t1", status: { app: "claude-code", state: "blocked" } },
    t2: { ...agent("t2", "Ready report", 3), status: { app: "claude-code", state: "done" }, turn: 2 },
    t3: { ...agent("t3", "Still working", 4), status: { app: "claude-code", state: "working" } },
    t4: { ...agent("t4", "Quiet idle", 5), status: { app: "claude-code", state: "idle" } },
  };

  beforeEach(() => {
    useTerminals.setState({ byMachine: { m1: { terminals: terms } } } as any);
    useAgentOrder.setState({ order: ["m1/t1@1", "m1/t2@3", "m1/t3@4", "m1/t4@5"] });
  });

  it("folding keeps blocked and unseen done top-level agents visible and hides working, idle, and sub-agents", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    await fireEvent.press(list(v).getByLabelText("hilltop-compute"));
    expect(useUi.getState().folded.m1).toBe(true);
    expect(list(v).getByLabelText("agent Needs approval")).toBeTruthy();
    expect(list(v).getByLabelText("agent Ready report")).toBeTruthy();
    expect(list(v).queryByLabelText("agent Still working")).toBeNull();
    expect(list(v).queryByLabelText("agent Quiet idle")).toBeNull();
    expect(list(v).queryByLabelText("sub-agent Helper sub")).toBeNull();
  }, 20_000);

  it("tapping a visible attention agent opens it in chat-pane while staying folded, and drops it once seen or answered", async () => {
    size(...LANDSCAPE);
    const v = await open("/");
    await fireEvent.press(list(v).getByLabelText("hilltop-compute"));
    await fireEvent.press(list(v).getByText("Ready report"));
    expect(chat(v).getByText("Ready report")).toBeTruthy();
    expect(useUi.getState().folded.m1).toBe(true);

    await act(async () => {
      useTerminals.setState({
        byMachine: {
          m1: {
            terminals: {
              ...terms,
              t1: { ...terms.t1, status: { app: "claude-code", state: "working" } },
              t2: { ...terms.t2, labels: { "herdr.seen": "2" } },
            },
          },
        },
      } as any);
    });
    expect(useUi.getState().folded.m1).toBe(true);
    expect(list(v).queryByLabelText("agent Needs approval")).toBeNull();
    expect(list(v).queryByLabelText("agent Ready report")).toBeNull();
  }, 20_000);

  it("keyboard walk to a hidden agent or sub-agent unfolds the machine", async () => {
    size(...LANDSCAPE);
    useUi.setState({ selected: "m1/t2", folded: { m1: true } });
    const v = await open("/");
    expect(list(v).queryByLabelText("agent Still working")).toBeNull();
    await key("agentDown");
    expect(chat(v).getByText("Still working")).toBeTruthy();
    expect(useUi.getState().folded.m1).toBeUndefined();
    expect(list(v).getByLabelText("agent Still working")).toBeTruthy();

    await act(async () => { useUi.setState({ selected: "m1/t1", folded: { m1: true } }); });
    expect(list(v).queryByLabelText("sub-agent Helper sub")).toBeNull();
    await key("subDown");
    expect(chat(v).getByText("Helper sub")).toBeTruthy();
    expect(useUi.getState().folded.m1).toBeUndefined();
    expect(list(v).getByLabelText("sub-agent Helper sub")).toBeTruthy();
  }, 20_000);

  it("with foldedAgents off, folding hides attention agents too", async () => {
    size(...LANDSCAPE);
    useSettings.getState().update({ foldedAgents: false });
    const v = await open("/");
    await fireEvent.press(list(v).getByLabelText("hilltop-compute"));
    expect(useUi.getState().folded.m1).toBe(true);
    expect(list(v).queryByLabelText("agent Needs approval")).toBeNull();
    expect(list(v).queryByLabelText("agent Ready report")).toBeNull();
  }, 20_000);
});
