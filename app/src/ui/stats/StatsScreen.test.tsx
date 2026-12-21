import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { keepActivity, weeksThatFit } from "@harns/core/model/activity.js";
import { STATS_PARTS } from "@harns/core/model/stats-parts.js";
import { dayKey } from "@harns/core/model/token-usage.js";
import { refreshUsage } from "@/services/usage-controller";
import { useSettings } from "@/stores";
import { DEFAULT_SETTINGS, type StatsPartId } from "@/stores/settings";
import { useUsage } from "@/stores/usage";
import { ThemeProvider } from "@/ui/theme";
import { ACTIVITY_GAP, ACTIVITY_HEIGHT, ACTIVITY_SQUARE, DAY_BAR_HEIGHT, MODEL_FOOTPRINT, pickActivityDay } from "./StatsParts";
import { StatsScreen } from "./StatsScreen";

let focusCleanup: (() => void) | undefined;
jest.mock("expo-router", () => ({
  useFocusEffect: (fn: () => void | (() => void)) => {
    const { useEffect } = require("react");
    useEffect(() => {
      const clean = fn();
      focusCleanup = typeof clean === "function" ? clean : undefined;
      return clean;
    }, [fn]);
  },
}));

jest.mock("@/services/usage-controller", () => ({ refreshUsage: jest.fn(async () => {}) }));

const mockAgentCounts = jest.fn(() => ({ working: 2, blocked: 1 }));
const defaultMachineRows = [
  { key: "m1", name: "hilltop-compute", online: true, agents: 2, working: 1, blocked: 1, cpu: 24, memory: 61, gpu: ["RTX 4090, 75"] },
  { key: "m2", name: "laptop", online: true, agents: 1, working: 1, blocked: 0, cpu: 12, memory: 40, gpu: [] },
  { key: "m3", name: "nas", online: false, agents: 0, working: 0, blocked: 0, cpu: null, memory: null, gpu: [] },
];
const mockMachineRows = jest.fn((_active: boolean) => defaultMachineRows);
const defaultContainerReads = [
  {
    key: "m1",
    name: "hilltop-compute",
    list: [
      { name: "postgres", image: "postgres:16", up: "Up 3 days", health: "healthy" },
      { name: "worker", image: "harns/worker:latest", up: "Up 2 hours", health: "unhealthy" },
    ],
  },
  { key: "m2", name: "laptop", error: "Cannot connect to the Docker daemon" },
];
const mockContainerReads = jest.fn<any, [boolean]>(() => defaultContainerReads);

jest.mock("@/services/stats-live", () => ({
  useAgentCounts: () => mockAgentCounts(),
  useMachineRows: (active: boolean) => mockMachineRows(active),
  useContainerReads: (active: boolean) => mockContainerReads(active),
}));

const slotAt = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(10, 0, 0, 0);
  return String(Math.floor(d.getTime() / 1000));
};
const keyOf = (daysAgo: number) => dayKey(Number(slotAt(daysAgo)) * 1000);

function seedUsage(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  const s = now / 1000;
  const byMachine = {
    m1: {
      claude: {
        [slotAt(0)]: [1_200_000, 0, { "claude-opus-5-5": 1_200_000 }],
        [slotAt(2)]: [2_000_000, 0, { "claude-sonnet-4-6": 2_000_000 }],
        [slotAt(20)]: [4_000_000, 0, { "gpt-6.1-sol": 4_000_000 }],
      },
      codex: {
        [slotAt(0)]: [400_000, 0, { "gpt-5.4": 400_000 }],
      },
    },
  };
  const activity = keepActivity(null, byMachine, now);
  useUsage.getState().set({
    at: now,
    errors: {},
    byMachine: byMachine as any,
    quota: {
      Claude: { fiveHour: { used: 38, resetsAt: s + 7200 }, sevenDay: { used: 80, resetsAt: s + 86400 * 2 } },
      Codex: { error: "Signed out" },
      Antigravity: { error: "Not installed" },
    },
    activity,
    ...overrides,
  } as any);
}

beforeEach(async () => {
  focusCleanup = undefined;
  (refreshUsage as jest.Mock).mockClear();
  mockAgentCounts.mockClear();
  mockMachineRows.mockReset();
  mockMachineRows.mockImplementation(() => defaultMachineRows);
  mockContainerReads.mockReset();
  mockContainerReads.mockImplementation(() => defaultContainerReads);
  await act(async () => {
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    seedUsage();
  });
});

describe("StatsScreen", () => {
  it("shows the default parts in STATS_PARTS order, keeps Containers and Week off, and skips container polling while off", async () => {
    const v = await render(<StatsScreen />);
    const partIds = v.getAllByTestId(/^part-/).map((el) => el.props.testID.replace("part-", ""));
    expect(partIds).toEqual(["today", "limits", "activity", "models", "machines"]);
    expect(v.queryByTestId("part-containers")).toBeNull();
    expect(v.queryByTestId("part-week")).toBeNull();
    expect(mockContainerReads).not.toHaveBeenCalled();
    expect(mockMachineRows).toHaveBeenCalledWith(true);

    // Header and Today figures
    expect(v.getByText("Stats")).toBeTruthy();
    expect(v.getByText("1.6M")).toBeTruthy();
    expect(v.getByText("so far")).toBeTruthy();
    expect(v.getByText("14-day avg")).toBeTruthy();
    expect(v.getByText("working")).toBeTruthy();
    expect(v.getByText("need you")).toBeTruthy();
    expect(v.getByText("today")).toBeTruthy();

    // Limits: Claude has bars, Codex shows its error instead of bars, Antigravity is hidden
    expect(v.getByText("Claude Code")).toBeTruthy();
    expect(v.getByTestId("limit-Claude-5h")).toBeTruthy();
    expect(v.getByTestId("limit-Claude-7d")).toBeTruthy();
    expect(v.getByText("Codex")).toBeTruthy();
    expect(v.getByText("Signed out")).toBeTruthy();
    expect(v.queryByTestId("limit-Codex-5h")).toBeNull();
    expect(v.queryByTestId("limit-row-Antigravity")).toBeNull();

    // Activity: year total with coins icon
    expect(v.getByLabelText("icon coins")).toBeTruthy();
    expect(v.getByText(/this year/)).toBeTruthy();

    // Machines: online with GPU, online without GPU (empty slot), offline with no bars
    expect(v.getByText("2 of 3 online")).toBeTruthy();
    expect(v.getByTestId("machine-meter-m1-gpu")).toBeTruthy();
    expect(v.getByTestId("machine-gpu-empty-m2")).toBeTruthy();
    expect(v.queryByTestId("machine-meter-m2-gpu")).toBeNull();
    expect(v.queryByTestId("machine-meter-m3-cpu")).toBeNull();
    expect(v.getByText("offline")).toBeTruthy();
  });

  it("toggling parts shows Containers and This week, and calls useContainerReads with active only while Containers is on", async () => {
    await act(async () => {
      useSettings.getState().update({ statsParts: { containers: true, week: true, today: false } });
    });
    const v = await render(<StatsScreen />);
    const partIds = v.getAllByTestId(/^part-/).map((el) => el.props.testID.replace("part-", ""));
    expect(partIds).toEqual(["limits", "activity", "models", "machines", "containers", "week"]);
    expect(mockContainerReads).toHaveBeenCalledWith(true);

    // Containers rendered with machine summary, running containers, and Docker error
    expect(v.getByText("2 running")).toBeTruthy();
    expect(v.getByText("postgres")).toBeTruthy();
    expect(v.getByText("worker")).toBeTruthy();
    expect(v.getByText("can't read Docker")).toBeTruthy();

    // This week by harness rendered
    expect(v.getByTestId("week-row-claude")).toBeTruthy();
    expect(v.getByTestId("week-row-codex")).toBeTruthy();

    // Blurring the screen sets active to false
    await act(async () => { focusCleanup?.(); });
    expect(mockContainerReads).toHaveBeenLastCalledWith(false);
    expect(mockMachineRows).toHaveBeenLastCalledWith(false);
  });

  it("Models span button has a 44 px target, cycles spans, supports both styles, and keeps one height", async () => {
    const v = await render(<StatsScreen />);
    const spanBtn = v.getByTestId("models-span");
    const spanStyle = StyleSheet.flatten(spanBtn.props.style);
    expect(spanStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(spanStyle.minWidth).toBeGreaterThanOrEqual(44);
    expect(spanBtn.props.accessibilityRole).toBe("button");

    // Default style is column with legend; fixed footprint height
    expect(StyleSheet.flatten(v.getByTestId("models-body").props.style).height).toBe(MODEL_FOOTPRINT);
    expect(v.getByTestId("model-part-sonnet-4-6")).toBeTruthy();
    expect(v.getByTestId("model-row-sonnet-4-6")).toBeTruthy();
    expect(v.queryByText("GPT 6.1 Sol")).toBeNull(); // 20 days ago, outside 14-day span

    // Cycle to 30 days: GPT 6.1 Sol appears, body height stays identical
    await fireEvent.press(spanBtn);
    expect(useSettings.getState().modelsSpan).toBe("30");
    expect(v.getByText("30 days")).toBeTruthy();
    expect(v.getByText("GPT 6.1 Sol")).toBeTruthy();
    expect(StyleSheet.flatten(v.getByTestId("models-body").props.style).height).toBe(MODEL_FOOTPRINT);

    // Cycle to This year, then back to 14 days
    await fireEvent.press(v.getByTestId("models-span"));
    expect(useSettings.getState().modelsSpan).toBe("year");
    expect(v.getByText("This year")).toBeTruthy();
    await fireEvent.press(v.getByTestId("models-span"));
    expect(useSettings.getState().modelsSpan).toBe("14");

    // Switch to ranked bars style
    await act(async () => { useSettings.getState().update({ modelsStyle: "bars" }); });
    expect(v.getByTestId("model-bar-sonnet-4-6")).toBeTruthy();
    expect(v.queryByTestId("model-part-sonnet-4-6")).toBeNull();
    expect(StyleSheet.flatten(v.getByTestId("models-body").props.style).height).toBe(MODEL_FOOTPRINT);

    // Empty models still keeps the same footprint height
    await act(async () => { seedUsage({ byMachine: {} }); });
    expect(v.getByText("No model named in this span yet.")).toBeTruthy();
    expect(StyleSheet.flatten(v.getByTestId("models-body").props.style).height).toBe(MODEL_FOOTPRINT);
  });

  it("tapping columns, limits, activity squares, models, machine meters and containers toggles one detail per part", async () => {
    await act(async () => {
      useSettings.getState().update({ statsParts: { containers: true } });
    });
    const v = await render(<StatsScreen />);

    // Today column: full-height target, tap shows detail, second tap hides, tapping another replaces it
    const todayBar = v.getByTestId(`today-bar-${keyOf(0)}`);
    expect(StyleSheet.flatten(todayBar.props.style).height).toBe(DAY_BAR_HEIGHT);
    expect(todayBar.props.accessibilityRole).toBe("button");
    await fireEvent.press(todayBar);
    expect(v.getByTestId("detail-today").props.children).toBe(todayBar.props.accessibilityLabel);
    const otherBar = v.getByTestId(`today-bar-${keyOf(2)}`);
    await fireEvent.press(otherBar);
    expect(v.getByTestId("detail-today").props.children).toBe(otherBar.props.accessibilityLabel);
    await fireEvent.press(otherBar);
    expect(v.queryByTestId("detail-today")).toBeNull();

    // Limits window
    const limitBtn = v.getByTestId("limit-Claude-5h");
    expect(limitBtn.props.accessibilityRole).toBe("button");
    await fireEvent.press(limitBtn);
    expect(v.getByTestId("detail-limits").props.children).toMatch(/Claude 5h: 62% left · resets in/);
    await fireEvent.press(limitBtn);
    expect(v.queryByTestId("detail-limits")).toBeNull();

    // Activity chart: single pressable responder, picks square under finger after layout
    const grid = v.getByTestId("activity-grid");
    expect(grid.props.accessibilityRole).toBe("button");
    await fireEvent(grid, "layout", { nativeEvent: { layout: { width: 300, height: ACTIVITY_HEIGHT } } });
    const weeks = weeksThatFit(300, ACTIVITY_SQUARE, ACTIVITY_GAP);
    expect(weeks).toBe(20);
    // Tap the top-left square (oldest week, Sunday)
    await fireEvent(grid, "press", { nativeEvent: { locationX: 4, locationY: 4 } });
    expect(v.getByTestId("detail-activity")).toBeTruthy();
    const firstDetail = v.getByTestId("detail-activity").props.children;
    expect(firstDetail).toMatch(/:/);
    // Same tap hides it
    await fireEvent(grid, "press", { nativeEvent: { locationX: 4, locationY: 4 } });
    expect(v.queryByTestId("detail-activity")).toBeNull();

    // Models
    const modelBtn = v.getByTestId("model-row-sonnet-4-6");
    expect(modelBtn.props.accessibilityRole).toBe("button");
    await fireEvent.press(modelBtn);
    expect(v.getByTestId("detail-models").props.children).toBe(modelBtn.props.accessibilityLabel);
    await fireEvent.press(modelBtn);
    expect(v.queryByTestId("detail-models")).toBeNull();

    // Machine meter
    const cpuBtn = v.getByTestId("machine-meter-m1-cpu");
    expect(cpuBtn.props.accessibilityRole).toBe("button");
    await fireEvent.press(cpuBtn);
    expect(v.getByTestId("detail-machines").props.children).toBe("hilltop-compute · cpu: 24%");
    await fireEvent.press(cpuBtn);
    expect(v.queryByTestId("detail-machines")).toBeNull();

    // Container and Docker error header
    const containerBtn = v.getByTestId("container-m1-postgres");
    expect(containerBtn.props.accessibilityRole).toBe("button");
    await fireEvent.press(containerBtn);
    expect(v.getByTestId("detail-containers").props.children).toBe("postgres:16");
    const errHost = v.getByTestId("containers-host-m2");
    expect(errHost.props.accessibilityRole).toBe("button");
    await fireEvent.press(errHost);
    expect(v.getByTestId("detail-containers").props.children).toBe("Cannot connect to the Docker daemon");
    await fireEvent.press(errHost);
    expect(v.queryByTestId("detail-containers")).toBeNull();
  });

  it("pickActivityDay returns null for missing coords or future slots", () => {
    const sample = [[{ key: "a", start: 0, tokens: 10, level: 1 }, null, null, null, null, null, null]];
    expect(pickActivityDay(sample, 2, 2, 100, 70)?.key).toBe("a");
    expect(pickActivityDay(sample, 2, 65, 100, 70)).toBeNull();
    expect(pickActivityDay(sample, undefined, 2, 100, 70)).toBeNull();
  });

  it("shows the empty state when all parts are turned off", async () => {
    const allOff = Object.fromEntries(STATS_PARTS.map((p) => [p.id, false])) as Partial<Record<StatsPartId, boolean>>;
    await act(async () => { useSettings.getState().update({ statsParts: allOff }); });
    const v = await render(<StatsScreen />);
    expect(v.getByText(/Settings.*Stats/)).toBeTruthy();
    expect(v.queryAllByTestId(/^part-/)).toEqual([]);
  });

  it("refreshes on button press and stale focus, shows Busy before first reading, and notes unanswered machines", async () => {
    await act(async () => {
      seedUsage({ at: null, errors: { m2: "timeout", m3: "offline" } });
    });
    const v = await render(<StatsScreen />);
    expect(refreshUsage).toHaveBeenCalledTimes(1);
    expect(v.getByText("Showing the last reading for 2 machines that didn't answer.")).toBeTruthy();

    await fireEvent.press(v.getByLabelText("Refresh stats"));
    expect(refreshUsage).toHaveBeenCalledTimes(2);

    // Fresh reading does not auto-refresh on focus
    await v.unmount();
    (refreshUsage as jest.Mock).mockClear();
    await act(async () => { seedUsage({ at: Date.now() }); });
    const fresh = await render(<StatsScreen />);
    expect(refreshUsage).not.toHaveBeenCalled();
    expect(fresh.queryByText(/didn't answer/)).toBeNull();
  });

  it("uses E Ink still scrolling, still tracks and still busy mark under E Ink", async () => {
    await act(async () => { seedUsage({ at: null }); });
    const v = await render(
      <ThemeProvider name="eink">
        <StatsScreen />
      </ThemeProvider>,
    );
    expect(v.getByLabelText("Stats parts").props).toMatchObject({
      overScrollMode: "never",
      showsVerticalScrollIndicator: false,
    });
    expect(v.getByLabelText("busy")).toBeTruthy();
  });

  it("handles Containers reading and missing-Docker states", async () => {
    await act(async () => { useSettings.getState().update({ statsParts: { containers: true } }); });
    mockContainerReads.mockReturnValue(null);
    const reading = await render(<StatsScreen />);
    expect(reading.getByText("Reading…")).toBeTruthy();
    await reading.unmount();

    mockContainerReads.mockReturnValue([{ key: "m1", name: "hilltop-compute", missing: true }]);
    const missing = await render(<StatsScreen />);
    expect(missing.getByText("No machine here has Docker.")).toBeTruthy();
  });

  it("memoizes sibling parts so a live machine update does not re-render Today", async () => {
    let bumpMachines: (() => void) | null = null;
    mockMachineRows.mockImplementation((active: boolean) => {
      const { useState } = require("react");
      const [cpu, setCpu] = useState(24);
      bumpMachines = () => setCpu(88);
      return [{ key: "m1", name: "hilltop-compute", online: active, agents: 1, working: 1, blocked: 0, cpu, memory: 50, gpu: [] }];
    });
    const v = await render(<StatsScreen />);
    const callsBefore = mockAgentCounts.mock.calls.length;
    await act(async () => { bumpMachines?.(); });
    expect(v.getByText("88%")).toBeTruthy();
    expect(mockAgentCounts.mock.calls.length).toBe(callsBefore);
  });
});
