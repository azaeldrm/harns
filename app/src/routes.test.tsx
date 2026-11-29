import { renderRouter } from "expo-router/testing-library";
import path from "path";

const APP = path.join(__dirname, "app");

describe("routes", () => {
  it.each([
    ["/", "Machines"],
    ["/past", "Past sessions"],
    ["/usage", "Usage"],
    ["/settings", "Settings"],
    ["/new", "New agent"],
    ["/connect", "Connect"],
    ["/agent/homelab-compute/t7", "homelab-compute/t7"],
  ])("%s renders %s", async (url, label) => {
    const view = await renderRouter(APP, { initialUrl: url });
    expect((await view.findAllByLabelText(label)).length).toBeGreaterThan(0);
  });

  it("the diagnostics route renders in debug builds", async () => {
    const view = await renderRouter(APP, { initialUrl: "/dev/diagnostics" });
    expect(await view.findByLabelText("Diagnostics")).toBeTruthy();
  });
});
