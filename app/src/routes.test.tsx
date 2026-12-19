import { renderRouter } from "expo-router/testing-library";
import path from "path";
import { agentLink } from "@/services/agent-link";

const APP = path.join(__dirname, "app");

describe("routes", () => {
  it.each([
    ["/", "Machines"],
    ["/stats", "Stats"],
    ["/past", "Past sessions"],
    ["/settings", "Settings"],
    ["/new", "New agent"],
    ["/connect", "Connect"],
    ["/agent/homelab-compute/t7", "Agent"],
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

  it.each([["homelab-compute", "t7"], ["azael's laptop (50%)", "t2m8"], ["nas.local/β", "t1"]])("the link to an agent on %s opens that one", async (machine, address) => {
    const view = await renderRouter(APP, { initialUrl: agentLink(machine, address).replace("harns:/", "") });
    expect((await view.findAllByLabelText("Agent")).length).toBeGreaterThan(0);
    expect(view.getSearchParams()).toMatchObject({ machine, address });
  });

  it("the diagnostics route renders in debug builds", async () => {
    const view = await renderRouter(APP, { initialUrl: "/dev/diagnostics" });
    expect(await view.findByLabelText("Diagnostics")).toBeTruthy();
  });
});
