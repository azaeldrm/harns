import { act, fireEvent, render } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { StyleSheet } from "react-native";
import { dayKey } from "@harns/core/model/token-usage.js";
import { brightest, rangeColor } from "@harns/core/model/tones.js";
import { formatDayDate, type Quota, type Service, type Slots } from "@/services/usage";
import { refreshUsage } from "@/services/usage-controller";
import { useUsage } from "@/stores/usage";
import { ThemeProvider, themeFor } from "@/ui/theme";
import { UsageSheet, UsageStrip } from "./UsageViews";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("@/services/usage-controller", () => ({ refreshUsage: jest.fn() }));

const at = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(10, 0, 0, 0);
  return String(Math.floor(d.getTime() / 1000));
};
const keyOf = (daysAgo: number) => dayKey(Number(at(daysAgo)) * 1000);

const baseState = (): { at: number; errors: Record<string, string>; byMachine: Record<string, Slots>; quota: Partial<Record<Service, Quota>> } => ({
  at: Date.now(),
  errors: {},
  byMachine: {
    m1: {
      claude: { [at(0)]: [1_200_000, 0], [at(2)]: [1_000_000, 0] },
      codex: { [at(0)]: [400_000, 0] },
      hermes: { [at(2)]: [2_500_000, 0] },
      antigravity: { [at(2)]: [500_000, 0] },
    },
  },
  quota: {
    Claude: { fiveHour: { used: 38, resetsAt: null }, sevenDay: { used: 92, resetsAt: null } },
    Codex: { error: "Signed out" },
  },
});

beforeEach(async () => {
  (refreshUsage as jest.Mock).mockClear();
  await act(async () => { useUsage.getState().set(baseState()); });
});

describe("Usage", () => {
  it("shows today's headline, 14 solid selectable bars with 2 px stubs for empty days, and selecting a day updates headline and program order", async () => {
    const v = await render(<UsageSheet />);
    const todayKey = keyOf(0);
    const busiestKey = keyOf(2);
    const emptyKey = keyOf(5);
    const t = themeFor("mono");

    expect(v.getByTestId("usage-day-label").props.children.join("")).toBe("Today, every machine");
    expect(v.getByTestId("usage-total").props.children).toBe("1.6M");
    expect(v.getByTestId(`day-${todayKey}`).props.accessibilityState).toEqual({ selected: true });
    expect(v.getByTestId(`day-${busiestKey}`).props.accessibilityState).toEqual({ selected: false });
    expect(StyleSheet.flatten(v.getByTestId(`bar-${todayKey}`).props.style).backgroundColor).toBe(brightest(t.c));
    expect(StyleSheet.flatten(v.getByTestId(`bar-${busiestKey}`).props.style).height).toBe(132);
    expect(StyleSheet.flatten(v.getByTestId(`bar-${emptyKey}`).props.style).height).toBe(2);

    // Today's breakdown: Claude Code (1.2M) before Codex (400K)
    const todayRows = v.getAllByTestId(/^program-row-/).map((el) => el.props.testID);
    expect(todayRows).toEqual(["program-row-claude", "program-row-codex"]);

    // Selecting another day updates the headline, bar highlight, and program rows sorted most first
    await fireEvent.press(v.getByTestId(`day-${busiestKey}`));
    expect(v.getByTestId("usage-day-label").props.children.join("")).toBe(`${formatDayDate(busiestKey)}, every machine`);
    expect(v.getByTestId("usage-total").props.children).toBe("4.0M");
    expect(v.getByTestId(`day-${busiestKey}`).props.accessibilityState).toEqual({ selected: true });
    expect(v.getByTestId(`day-${todayKey}`).props.accessibilityState).toEqual({ selected: false });
    expect(StyleSheet.flatten(v.getByTestId(`bar-${busiestKey}`).props.style).backgroundColor).toBe(brightest(t.c));
    const busiestRows = v.getAllByTestId(/^program-row-/).map((el) => el.props.testID);
    expect(busiestRows).toEqual(["program-row-hermes", "program-row-claude", "program-row-antigravity"]);
  });

  it("an empty day says No tokens this day while keeping room for three rows", async () => {
    const v = await render(<UsageSheet />);
    const emptyKey = keyOf(5);
    await fireEvent.press(v.getByTestId(`day-${emptyKey}`));
    expect(v.getByTestId("usage-total").props.children).toBe("0");
    expect(v.getByText("No tokens this day")).toBeTruthy();
    expect(StyleSheet.flatten(v.getByTestId("usage-programs").props.style).minHeight).toBe(84);
  });

  it("Limits left table fills bars with what is left, colours by what is used, and handles errors, reading, and unknown windows", async () => {
    const t = themeFor("mono");
    useUsage.getState().set({
      ...baseState(),
      quota: {
        Claude: { fiveHour: { used: 38, resetsAt: null }, sevenDay: { used: 92, resetsAt: null } },
        Codex: { error: "Signed out" },
        Antigravity: { fiveHour: { used: 1, resetsAt: null }, sevenDay: null },
      },
    });
    const v = await render(<UsageSheet />);
    expect(v.getByText("Limits left")).toBeTruthy();
    expect(v.getByLabelText("Claude Code 5-hour 62% left")).toBeTruthy();
    expect(v.getByLabelText("Claude Code Weekly 8% left")).toBeTruthy();
    const fiveStyle = StyleSheet.flatten(v.getByTestId("limit-fill-Claude Code-5-hour").props.style);
    const weekStyle = StyleSheet.flatten(v.getByTestId("limit-fill-Claude Code-Weekly").props.style);
    expect(fiveStyle.width).toBe("62%");
    expect(fiveStyle.backgroundColor).toBe(rangeColor(t.c, 0.38));
    expect(weekStyle.width).toBe("8%");
    expect(weekStyle.backgroundColor).toBe(rangeColor(t.c, 0.92));

    expect(v.getByText("Signed out")).toBeTruthy();
    expect(v.getByLabelText("Antigravity 5-hour 99% left")).toBeTruthy();
    expect(v.getByLabelText("Antigravity Weekly unknown")).toBeTruthy();
    expect(v.getByText("—")).toBeTruthy();

    // Missing quota shows Reading…
    await act(async () => { useUsage.getState().set({ ...baseState(), quota: {} }); });
    expect(v.getAllByText("Reading…").length).toBe(2);
  });

  it("hides Antigravity when not installed or absent, and never shows Claude and GPT models text", async () => {
    const v = await render(<UsageSheet />);
    // Absent
    expect(v.queryByTestId("limit-row-Antigravity")).toBeNull();
    // Not installed
    await act(async () => { useUsage.getState().set({ ...baseState(), quota: { ...baseState().quota, Antigravity: { error: "Not installed" } } }); });
    expect(v.queryByTestId("limit-row-Antigravity")).toBeNull();
    // Installed (even if an extra `also` field were present at runtime)
    await act(async () => {
      useUsage.getState().set({
        ...baseState(),
        quota: {
          ...baseState().quota,
          Antigravity: {
            fiveHour: { used: 43.5, resetsAt: null },
            sevenDay: { used: 12, resetsAt: null },
            also: [{ name: "Claude and GPT models", fiveHour: { used: 0.3, resetsAt: null }, sevenDay: { used: 0.2, resetsAt: null } }],
          } as any,
        },
      });
    });
    expect(v.getByTestId("limit-row-Antigravity")).toBeTruthy();
    expect(v.getByLabelText("Antigravity 5-hour 57% left")).toBeTruthy();
    expect(v.getByLabelText("Antigravity Weekly 88% left")).toBeTruthy();
    expect(v.queryByText(/Claude and GPT models/i)).toBeNull();
  });

  it("uses theme tokens in harns and Lively themes, and keeps machine-error note and stale refresh", async () => {
    await act(async () => { useUsage.getState().set({ ...baseState(), at: Date.now() - 120_000, errors: { m2: "timeout" } }); });
    const t = themeFor("lively");
    const v = await render(<ThemeProvider name="lively"><UsageSheet /></ThemeProvider>);
    expect(refreshUsage).toHaveBeenCalledTimes(1);
    expect(v.getByText("Showing the last reading for 1 machine that didn't answer.")).toBeTruthy();
    expect(StyleSheet.flatten(v.getByTestId(`bar-${keyOf(0)}`).props.style).backgroundColor).toBe(brightest(t.c));
    expect(StyleSheet.flatten(v.getByTestId("limit-fill-Claude Code-Weekly").props.style).backgroundColor).toBe(rangeColor(t.c, 0.92));
  });

  it("the strip under the tree shows today's tokens and no limits (they're in the sheet)", async () => {
    const v = await render(<UsageStrip />);
    expect(v.getByLabelText("Tokens today").props.children.join("")).toBe("1.6M today");
    expect(v.queryByLabelText(/^Claude |^Codex /)).toBeNull();
    expect(v.queryByLabelText(/^logo /)).toBeNull();
  });

  it("a long press on the strip ticks and opens the usage sheet", async () => {
    const v = await render(<UsageStrip />);
    await fireEvent(v.getByLabelText("Usage strip"), "longPress");
    expect(Haptics.impactAsync).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/usage");
  });
});
