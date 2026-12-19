import { act, fireEvent, render } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import * as Reanimated from "react-native-reanimated";
import { topStatus } from "@harns/core/model/agents.js";
import { links } from "@/services/links";
import { useAgentOrder, useUi } from "@/stores";
import { ThemeProvider } from "@/ui/theme";
import { MACHINE_PLUS_ITEMS } from "./machine-plus";
import { MachineSection } from "./MachineTree";
import { TreeScrollView } from "./TreeScrollView";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("./context", () => ({ useContextUse: () => null }));
const mockConn = { call: jest.fn(async () => ({ address: "t42" })) };
jest.mock("@/services/links", () => ({ links: { service: jest.fn() } }));
const service = links.service as jest.Mock;

function panOf(node: any) {
  let cur = node;
  while (cur && !cur.props?.__pan) cur = cur.parent;
  return cur?.props?.__pan;
}

const agentTitles = (v: Awaited<ReturnType<typeof render>>) =>
  v.getAllByLabelText(/^agent /).map((n) => String(n.props.accessibilityLabel).replace(/^agent /, ""));

const machine = { id: "m1", name: "hilltop-compute" } as any;
const terminals = { seq: 1, terminals: {
  t1: { address: "t1", created_ms: 1, state: "live", status: { app: "claude-code", state: "blocked" }, title: "Spec review", cwd: "/srv/work/ripple" },
  t2: { address: "t2", created_ms: 2, state: "live", status: { app: "claude-code", state: "done" }, title: "Benchmark", cwd: "/srv/work/benchmarks" },
} };

describe("machine header", () => {
  beforeEach(() => act(() => useUi.setState({ folded: {} })));

  it("a tap folds the machine's agents to a count and its most urgent mark; another unfolds them", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    expect(v.queryAllByLabelText(/^agent /).length + v.queryAllByText("Spec review").length).toBeGreaterThan(0);
    await fireEvent.press(v.getByLabelText("hilltop-compute"));
    expect(v.queryByText("Spec review")).toBeNull();
    expect(v.getByLabelText("2 agents")).toBeTruthy();
    expect(v.getAllByLabelText("Needs you").length).toBe(1);
    await fireEvent.press(v.getByLabelText("hilltop-compute"));
    expect(v.getByText("Spec review")).toBeTruthy();
  });

  it("a long press ticks and opens the machine's details", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent(v.getByLabelText("hilltop-compute"), "longPress");
    expect(Haptics.impactAsync).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/machine-card", params: { machine: "m1" } });
  });

  it("topStatus ranks as the desktop: needs you over done over working; idle shows nothing", () => {
    const r = (state: string) => ({ view: { state } });
    expect(topStatus([r("working"), r("blocked"), r("done")])).toBe("blocked");
    expect(topStatus([r("working"), r("done")])).toBe("done");
    expect(topStatus([r("idle"), r("shell")])).toBeNull();
  });
});

describe("sub-agent lines", () => {
  it("sub-agent rows sit back to back, so the lines from one to the next don't break", async () => {
    const family = { seq: 1, terminals: {
      t1: { address: "t1", created_ms: 1, state: "live", status: { app: "claude-code", state: "working" }, title: "Lead", cwd: "/w" },
      t2: { address: "t2", created_ms: 2, state: "live", parent: "t1", status: { app: "claude-code", state: "working" }, title: "One", cwd: "/w" },
      t3: { address: "t3", created_ms: 3, state: "live", parent: "t1", status: { app: "claude-code", state: "working" }, title: "Two", cwd: "/w" },
    } };
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={family as any} />);
    for (const title of ["One", "Two"]) {
      // the row's wrapper hung from the machine's line (46 px in)
      let hang: any = v.getByLabelText(`sub-agent ${title}`);
      while (hang && StyleSheet.flatten(hang.props.style)?.paddingLeft !== 46) hang = hang.parent;
      expect(StyleSheet.flatten(hang.props.style).paddingBottom).toBe(0);
    }
  });
});

describe("machine + menu", () => {
  beforeEach(() => {
    (router.push as jest.Mock).mockClear();
    mockConn.call.mockReset();
    mockConn.call.mockResolvedValue({ address: "t42" });
    service.mockReset();
    service.mockReturnValue({ conn: mockConn });
  });

  it("tapping + opens a menu with Terminal and Chat, and tapping outside closes it", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on hilltop-compute"));
    expect(router.push).not.toHaveBeenCalled();
    for (const item of MACHINE_PLUS_ITEMS) expect(v.getByLabelText(item.label)).toBeTruthy();
    await fireEvent.press(v.getByLabelText("Close"));
    expect(v.queryByLabelText("Start on hilltop-compute")).toBeNull();
  });

  it("Chat closes the menu and opens New agent on that machine", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on hilltop-compute"));
    await fireEvent.press(v.getByLabelText("Chat"));
    expect(v.queryByLabelText("Start on hilltop-compute")).toBeNull();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/new", params: { machine: "m1" } });
  });

  it("Terminal starts a shell once, shows busy while starting, then opens it", async () => {
    let resolveRun!: (v: { address: string }) => void;
    mockConn.call.mockImplementation(() => new Promise((r) => { resolveRun = r; }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on hilltop-compute"));
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(v.getByText("Starting…")).toBeTruthy();
    expect(v.getByLabelText("Terminal").props.accessibilityState).toEqual({ disabled: true, busy: true });
    // a second tap while starting does not start another terminal
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.run", expect.objectContaining({ line: expect.stringContaining("-l"), no_parent: true }));

    await act(async () => { resolveRun({ address: "t42" }); });
    expect(v.queryByLabelText("Start on hilltop-compute")).toBeNull();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "m1", address: "t42" } });
    expect(v.getByLabelText("New on hilltop-compute").props.accessibilityState).toEqual({ expanded: false, disabled: false, busy: false });
  });

  it("clears busy if starting a terminal fails so the user can retry", async () => {
    mockConn.call.mockRejectedValueOnce(new Error("timeout"));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on hilltop-compute"));
    await act(async () => { await fireEvent.press(v.getByLabelText("Terminal")); });
    expect(router.push).not.toHaveBeenCalled();
    expect(v.getByLabelText("Terminal").props.accessibilityState).toEqual({ disabled: false, busy: false });
  });

  it.each(["offline", "incompatible", "connecting"] as const)("disables + when the machine is %s", async (state) => {
    const v = await render(<MachineSection machine={machine} state={{ state }} terminals={terminals as any} />);
    const btn = v.getByLabelText("New on hilltop-compute");
    expect(btn.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(btn);
    expect(v.queryByLabelText("Start on hilltop-compute")).toBeNull();
  });
});

describe("agent ordering, drag and accessibility", () => {
  const three = {
    seq: 1,
    terminals: {
      t1: { address: "t1", created_ms: 100, state: "live", status: { app: "claude-code", state: "idle" }, title: "Alpha", cwd: "/a" },
      t1s: { address: "t1s", created_ms: 110, parent: "t1", state: "live", status: { app: "claude-code", state: "working" }, title: "Alpha Sub", cwd: "/a" },
      t2: { address: "t2", created_ms: 200, state: "live", status: { app: "claude-code", state: "idle" }, title: "Beta", cwd: "/b" },
      t3: { address: "t3", created_ms: 300, state: "live", status: { app: "claude-code", state: "idle" }, title: "Gamma", cwd: "/c" },
    },
  };

  beforeEach(async () => {
    (router.push as jest.Mock).mockClear();
    (Haptics.impactAsync as jest.Mock).mockClear();
    await act(async () => {
      useUi.setState({ folded: {} });
      useAgentOrder.setState({ order: ["m1/t1@100", "m1/t2@200", "m1/t3@300"], changed: {} });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders agents in the kept order and opens the actions sheet on hold without moving", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={three as any} />);
    expect(agentTitles(v)).toEqual(["Alpha", "Beta", "Gamma"]);

    const pan = panOf(v.getByLabelText("agent Alpha"));
    expect(pan.activateAfterLongPress).toBe(350);
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: 3, absoluteY: 100 });
      pan.onDeactivate({ canceled: false });
    });

    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent-actions", params: { machine: "m1", address: "t1" } });
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    expect(useAgentOrder.getState().order).toEqual(["m1/t1@100", "m1/t2@200", "m1/t3@300"]);
  });

  it("drags an agent with its sub-agent, locks scrolling, ticks haptics, and keeps the dropped order", async () => {
    const v = await render(
      <TreeScrollView testID="tree-scroll">
        <MachineSection machine={machine} state={{ state: "connected" }} terminals={three as any} />
      </TreeScrollView>,
    );
    expect(agentTitles(v)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(v.getByTestId("tree-scroll").props.scrollEnabled).toBe(true);

    const pan = panOf(v.getByLabelText("agent Alpha"));
    await act(async () => {
      pan.onActivate();
    });
    expect(v.getByTestId("tree-scroll").props.scrollEnabled).toBe(false);

    await act(async () => {
      pan.onUpdate({ translationX: 0, translationY: 140, absoluteY: 260 });
    });
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

    await act(async () => {
      pan.onDeactivate({ canceled: false });
    });
    expect(v.getByTestId("tree-scroll").props.scrollEnabled).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
    expect(useAgentOrder.getState().order).toEqual(["m1/t2@200", "m1/t3@300", "m1/t1@100"]);
    expect(agentTitles(v)).toEqual(["Beta", "Gamma", "Alpha"]);
    expect(v.getByLabelText("sub-agent Alpha Sub")).toBeTruthy();
  });

  it("uses zero Reanimated motion under E Ink and Remove animations, and still moves the row on drop", async () => {
    const moving = ["useAnimatedStyle", "useFrameCallback", "useDerivedValue", "withTiming", "withRepeat"] as const;
    const spies = moving.map((name) => jest.spyOn(Reanimated as unknown as Record<string, () => unknown>, name));

    const v = await render(
      <ThemeProvider name="eink">
        <MachineSection machine={machine} state={{ state: "connected" }} terminals={three as any} />
      </ThemeProvider>,
    );
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    const pan = panOf(v.getByLabelText("agent Gamma"));
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: -140, absoluteY: 120 });
      pan.onDeactivate({ canceled: false });
    });
    expect(useAgentOrder.getState().order).toEqual(["m1/t3@300", "m1/t1@100", "m1/t2@200"]);
    expect(agentTitles(v)).toEqual(["Gamma", "Alpha", "Beta"]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    // Remove animations on a non-E Ink theme also stays still
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const reduced = await render(
      <ThemeProvider name="mono">
        <MachineSection machine={machine} state={{ state: "connected" }} terminals={three as any} />
      </ThemeProvider>,
    );
    expect(agentTitles(reduced)).toEqual(["Gamma", "Alpha", "Beta"]);
    const rPan = panOf(reduced.getByLabelText("agent Beta"));
    await act(async () => {
      rPan.onActivate();
      rPan.onUpdate({ translationX: 0, translationY: -80, absoluteY: 140 });
      rPan.onDeactivate({ canceled: false });
    });
    expect(useAgentOrder.getState().order).toEqual(["m1/t3@300", "m1/t2@200", "m1/t1@100"]);
  });

  it("exposes Move up and Move down accessibility actions on agent rows", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={three as any} />);
    expect(v.getByLabelText("agent Alpha").props.accessibilityActions).toEqual([{ name: "moveDown", label: "Move down" }]);
    expect(v.getByLabelText("agent Beta").props.accessibilityActions).toEqual([
      { name: "moveUp", label: "Move up" },
      { name: "moveDown", label: "Move down" },
    ]);
    expect(v.getByLabelText("agent Gamma").props.accessibilityActions).toEqual([{ name: "moveUp", label: "Move up" }]);

    await act(async () => {
      await fireEvent(v.getByLabelText("agent Alpha"), "accessibilityAction", { nativeEvent: { actionName: "moveDown" } });
    });
    expect(agentTitles(v)).toEqual(["Beta", "Alpha", "Gamma"]);

    await act(async () => {
      await fireEvent(v.getByLabelText("agent Gamma"), "accessibilityAction", { nativeEvent: { actionName: "moveUp" } });
    });
    expect(agentTitles(v)).toEqual(["Beta", "Gamma", "Alpha"]);
  });

  it("keeps pinned agents first and plain terminals last while dragging unpinned agents", async () => {
    const mixed = {
      seq: 1,
      terminals: {
        p1: { address: "p1", created_ms: 50, state: "live", status: { app: "claude-code", state: "idle" }, title: "Pinned One", cwd: "/p", labels: { "herdr.pinned": "1" } },
        t1: { address: "t1", created_ms: 100, state: "live", status: { app: "claude-code", state: "idle" }, title: "Alpha", cwd: "/a" },
        t2: { address: "t2", created_ms: 200, state: "live", status: { app: "claude-code", state: "idle" }, title: "Beta", cwd: "/b" },
        sh: { address: "sh", created_ms: 300, state: "live", foreground: { name: "bash", cwd: "/s" } },
      },
    };
    await act(async () => {
      useAgentOrder.setState({ order: ["m1/t1@100", "m1/t2@200", "m1/p1@50"], changed: {} });
    });
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={mixed as any} />);
    expect(agentTitles(v)).toEqual(["Pinned One", "Alpha", "Beta"]);
    expect(v.getByLabelText("terminal bash")).toBeTruthy();

    // dragging Beta far upward stays within unpinned agents (below Pinned One)
    const pan = panOf(v.getByLabelText("agent Beta"));
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: -400, absoluteY: 20 });
      pan.onDeactivate({ canceled: false });
    });
    expect(agentTitles(v)).toEqual(["Pinned One", "Beta", "Alpha"]);
  });
});
