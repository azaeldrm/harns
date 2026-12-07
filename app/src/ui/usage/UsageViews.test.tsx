import { fireEvent, render } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { StyleSheet } from "react-native";
import { dayKey } from "@harns/core/model/token-usage.js";
import { useUsage } from "@/stores/usage";
import { UsageSheet, UsageStrip } from "./UsageViews";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("@/services/usage-controller", () => ({ refreshUsage: jest.fn() }));

const at = (daysAgo: number) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(10, 0, 0, 0); return String(Math.floor(d.getTime() / 1000)); };

beforeAll(() => useUsage.getState().set({
  at: Date.now(),
  byMachine: { m1: { claude: { [at(0)]: [1_200_000, 0], [at(2)]: [2_400_000, 0] }, codex: { [at(0)]: [400_000, 0] } } },
  quota: { Claude: { fiveHour: { used: 38, resetsAt: null }, sevenDay: { used: 29, resetsAt: null } }, Codex: { error: "Signed out" } },
}));

describe("Usage", () => {
  it("today's total, and bars as shares of the busiest day with today outlined", async () => {
    const v = await render(<UsageSheet />);
    expect(v.getByLabelText("Today's tokens").props.children[0]).toBe("1.6M");
    const today = StyleSheet.flatten(v.getByTestId("bar-today").props.style);
    expect(today.borderWidth).toBe(1);
    // the outline is as tall as today's own bar (all its parts), not the whole chart (found on the S24)
    const todayKey = dayKey(Date.now());
    const todayParts = v.queryAllByTestId(new RegExp(`^part-${todayKey}-`)).reduce((n, el) => n + parseFloat(String(StyleSheet.flatten(el.props.style).height)), 0);
    expect(parseFloat(String(today.height))).toBeCloseTo(Math.min(100, todayParts), 5);
    const key = dayKey(Number(at(0)) * 1000), busiest = dayKey(Number(at(2)) * 1000);
    expect(StyleSheet.flatten(v.getByTestId(`part-${key}-claude`).props.style).height).toBe("50%");
    expect(StyleSheet.flatten(v.getByTestId(`part-${busiest}-claude`).props.style).height).toBe("100%");
    expect(StyleSheet.flatten(v.getByTestId(`bar-${busiest}`).props.style).borderWidth).toBeUndefined();
  });
  it("Antigravity's card shows only where a machine has agy, with its other model group as a small line", async () => {
    const quota = useUsage.getState().quota;
    useUsage.getState().set({ quota: { ...quota, Antigravity: { error: "Not installed" } } });
    expect((await render(<UsageSheet />)).queryByLabelText("Antigravity quota")).toBeNull();
    useUsage.getState().set({ quota: { ...quota, Antigravity: { fiveHour: { used: 43.5, resetsAt: null }, sevenDay: { used: 12, resetsAt: null },
      also: [{ name: "Claude and GPT models", fiveHour: { used: 0.3, resetsAt: null }, sevenDay: { used: 0.2, resetsAt: null } }] } } });
    const v = await render(<UsageSheet />);
    expect(v.getByLabelText("Antigravity quota")).toBeTruthy();
    expect(v.getByLabelText("logo antigravity")).toBeTruthy();
    expect(v.getByLabelText("5-hour 57% left")).toBeTruthy();
    expect(v.getByText("Claude and GPT models: 5-hour 100% · weekly 100% left")).toBeTruthy();
    useUsage.getState().set({ quota });
  });

  it("quota cards say what's left, or why not", async () => {
    const v = await render(<UsageSheet />);
    expect(v.getByLabelText("5-hour 62% left")).toBeTruthy();
    expect(v.getByLabelText("Weekly 71% left")).toBeTruthy();
    expect(v.getByText("Signed out")).toBeTruthy();
  });
  it("the strip under the tree shows today's tokens and the quotas at a glance", async () => {
    const v = await render(<UsageStrip />);
    expect(v.getByLabelText("Tokens today").props.children.join("")).toBe("1.6M today");
    expect(v.getByLabelText("Claude 62% left")).toBeTruthy();
    expect(v.getByLabelText("Codex quota unknown")).toBeTruthy();
  });
  it("a long press on the strip ticks and opens the usage sheet", async () => {
    const v = await render(<UsageStrip />);
    await fireEvent(v.getByLabelText("Usage strip"), "longPress");
    expect(Haptics.impactAsync).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/usage");
  });
});
