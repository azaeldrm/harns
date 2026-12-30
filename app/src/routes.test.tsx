import { act, fireEvent, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import path from "path";
import { BackHandler } from "react-native";
import { agentLink } from "@/services/agent-link";
import { pressed } from "@/services/keys";

const APP = path.join(__dirname, "app");

describe("routes", () => {
  it.each([
    ["/", "Machines"],
    ["/stats", "Stats"],
    ["/past", "Past sessions"],
    ["/settings", "Settings"],
    ["/new", "New agent"],
    ["/connect", "Connect"],
    ["/agent/hilltop-compute/t7", "Agent"],
  ])("%s renders %s", async (url, label) => {
    const view = await renderRouter(APP, { initialUrl: url });
    expect((await view.findAllByLabelText(label)).length).toBeGreaterThan(0);
  }, 20_000); // the first route pays the cold load of every screen module (over 5 s on a slower Windows laptop)

  it("tabs appear in order: Machines, Stats, Past, Settings, with gauge for Stats", async () => {
    const view = await renderRouter(APP, { initialUrl: "/" });
    await view.findAllByLabelText("Machines");
    const tabs = view.getAllByLabelText(/, tab, \d+ of 4$/);
    expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Machines, tab, 1 of 4",
      "Stats, tab, 2 of 4",
      "Past, tab, 3 of 4",
      "Settings, tab, 4 of 4",
    ]);
    expect(view.getAllByLabelText("icon gauge").length).toBeGreaterThan(0);
  }, 20_000);

  it("/settings shows all eight sections, opens a section, and Back returns to the list", async () => {
    const view = await renderRouter(APP, { initialUrl: "/settings" });
    await view.findByText("Colours, app font, context bar");
    const menu = within(view.getByLabelText("Settings"));
    for (const name of ["General", "Chat & terminal", "Voice input", "Stats", "Notifications", "Voice assistant", "Machines", "About"]) {
      expect(menu.getByLabelText(new RegExp(`^${name}(,|$)`))).toBeTruthy();
    }
    await fireEvent.press(view.getByLabelText("General"));
    expect(view.getPathname()).toBe("/settings/general");
    expect(await view.findByText("Colours")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Back"));
    expect(view.getPathname()).toBe("/settings");
    expect(await view.findByText("Colours, app font, context bar")).toBeTruthy();
  }, 20_000);

  it.each([
    ["/settings/general", "Colours"],
    ["/settings/voice-assistant", "Allow Hoxus voice control"],
    ["/settings/notifications", "Notify me"],
  ])("deep link %s opens its section and Back returns to the list", async (url, marker) => {
    const added = jest.spyOn(BackHandler, "addEventListener");
    const view = await renderRouter(APP, { initialUrl: url });
    expect(await view.findByText(marker)).toBeTruthy();
    expect(view.getPathname()).toBe(url);

    const listener = added.mock.calls.filter(([ev]) => ev === "hardwareBackPress").at(-1)?.[1] as (() => boolean) | undefined;
    expect(listener).toBeDefined();
    let handled = false;
    await act(async () => { handled = listener!(); });
    expect(handled).toBe(true);
    expect(view.getPathname()).toBe("/settings");
    expect(await view.findByText("Colours, app font, context bar")).toBeTruthy();
    added.mockRestore();
  }, 20_000);

  it("Esc from a deep-linked section returns to the list", async () => {
    const view = await renderRouter(APP, { initialUrl: "/settings/stats" });
    expect(await view.findByText("Parts")).toBeTruthy();
    await act(async () => { pressed("escape"); });
    expect(view.getPathname()).toBe("/settings");
    expect(await view.findByText("Colours, app font, context bar")).toBeTruthy();
  }, 20_000);

  it("unknown /settings/<section> opens the list", async () => {
    const view = await renderRouter(APP, { initialUrl: "/settings/does-not-exist" });
    expect(await view.findByText("Colours, app font, context bar")).toBeTruthy();
    expect(view.getPathname()).toBe("/settings");
  }, 20_000);

  it("tapping the Settings tab while inside a section returns to the list without duplicate stack entries", async () => {
    // Deep link (single [section] entry in local stack)
    const deep = await renderRouter(APP, { initialUrl: "/settings/voice-assistant" });
    expect(await deep.findByText("Allow Hoxus voice control")).toBeTruthy();
    await fireEvent.press(deep.getByLabelText("Settings, tab, 4 of 4"));
    expect(deep.getPathname()).toBe("/settings");
    expect(await deep.findByText("Colours, app font, context bar")).toBeTruthy();
    await deep.unmount();

    // Pushed from list ([index, [section]] in local stack)
    const pushed = await renderRouter(APP, { initialUrl: "/settings" });
    await pushed.findByText("Colours, app font, context bar");
    await fireEvent.press(pushed.getByLabelText("General"));
    expect(pushed.getPathname()).toBe("/settings/general");
    await fireEvent.press(pushed.getByLabelText("Settings, tab, 4 of 4"));
    expect(pushed.getPathname()).toBe("/settings");
    expect(await pushed.findByText("Colours, app font, context bar")).toBeTruthy();
    const findRoute = (s: any, name: string): any => {
      for (const r of s?.routes ?? []) {
        if (r.name === name) return r;
        const found = findRoute(r.state, name);
        if (found) return found;
      }
      return undefined;
    };
    const settingsRoute = findRoute(pushed.getRouterState(), "settings");
    expect(settingsRoute?.state?.routes.map((r: any) => r.name)).toEqual(["index"]);
  }, 20_000);

  it("unknown /settings/<section> pushed from list leaves no duplicate index entry", async () => {
    const view = await renderRouter(APP, { initialUrl: "/settings" });
    await view.findByText("Colours, app font, context bar");
    await act(async () => { router.push("/settings/does-not-exist" as never); });
    expect(view.getPathname()).toBe("/settings");
    const findRoute = (s: any, name: string): any => {
      for (const r of s?.routes ?? []) {
        if (r.name === name) return r;
        const found = findRoute(r.state, name);
        if (found) return found;
      }
      return undefined;
    };
    const settingsRoute = findRoute(view.getRouterState(), "settings");
    expect(settingsRoute?.state?.routes.map((r: any) => r.name)).toEqual(["index"]);
  }, 20_000);

  it.each([["hilltop-compute", "t7"], ["amber's laptop (50%)", "t2m8"], ["nas.local/β", "t1"]])("the link to an agent on %s opens that one", async (machine, address) => {
    const view = await renderRouter(APP, { initialUrl: agentLink(machine, address).replace("harns:/", "") });
    expect((await view.findAllByLabelText("Agent")).length).toBeGreaterThan(0);
    expect(view.getSearchParams()).toMatchObject({ machine, address });
  });

  it("the diagnostics route renders in debug builds", async () => {
    const view = await renderRouter(APP, { initialUrl: "/dev/diagnostics" });
    expect(await view.findByLabelText("Diagnostics")).toBeTruthy();
  });
});
