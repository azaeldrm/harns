import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import * as Reanimated from "react-native-reanimated";
import { topStatus } from "@harns/core/model/agents.js";
import { links } from "@/services/links";
import { useAgentOrder, useMachines, useSettings, useUi } from "@/stores";
import { THIS_PHONE } from "@/stores/machines";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { ThemeProvider } from "@/ui/theme";
import { MACHINE_PLUS_ITEMS } from "./machine-plus";
import { MachineList, MachineSection } from "./MachineTree";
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

const hangOf = (node: any) => {
  let hang: any = node;
  while (hang && StyleSheet.flatten(hang.props?.style)?.paddingLeft !== 46) hang = hang.parent;
  return hang;
};

const hasStem = (v: Awaited<ReturnType<typeof render>>) => {
  const visit = (n: any): boolean => {
    if (!n || typeof n === "string") return false;
    const st = StyleSheet.flatten(n.props?.style);
    if (st?.position === "absolute" && st?.left === 32 && st?.top === 24 && st?.width === 1) return true;
    return (n.children ?? []).some(visit);
  };
  return visit(v.toJSON());
};

const machine = { id: "m1", name: "hilltop-compute" } as any;
const terminals = { seq: 1, terminals: {
  t1: { address: "t1", created_ms: 1, state: "live", status: { app: "claude-code", state: "blocked" }, title: "Spec review", cwd: "/srv/work/ripple" },
  t2: { address: "t2", created_ms: 2, state: "live", status: { app: "claude-code", state: "done" }, title: "Benchmark", cwd: "/srv/work/benchmarks" },
} };

describe("machine header", () => {
  beforeEach(() => act(() => {
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    useUi.setState({ folded: {}, selected: undefined, shows: 0, middle: null });
  }));

  it("a tap folds the machine's agents to a count, its most urgent mark, and attention rows; another unfolds them", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    expect(v.getByText("Spec review")).toBeTruthy();
    expect(v.getByText("Benchmark")).toBeTruthy();
    await fireEvent.press(v.getByLabelText("hilltop-compute"));
    expect(v.getByText("Spec review")).toBeTruthy();
    expect(v.queryByText("Benchmark")).toBeNull();
    expect(v.getByLabelText("2 agents")).toBeTruthy();
    expect(within(v.getByLabelText("hilltop-compute")).getAllByLabelText("Needs you").length).toBe(1);
    await fireEvent.press(v.getByLabelText("hilltop-compute"));
    expect(v.getByText("Spec review")).toBeTruthy();
    expect(v.getByText("Benchmark")).toBeTruthy();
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

describe("folded machine attention agents", () => {
  const rich = {
    seq: 1,
    terminals: {
      pin: { address: "pin", created_ms: 10, state: "live", status: { app: "claude-code", state: "done" }, turn: 2, title: "Pinned done", cwd: "/srv/work/ripple", labels: { "herdr.pinned": "1" } },
      blk: { address: "blk", created_ms: 20, state: "live", status: { app: "claude-code", state: "blocked" }, title: "Blocked lead", cwd: "/srv/work/ripple" },
      blkSub: { address: "blkSub", created_ms: 21, parent: "blk", state: "live", status: { app: "claude-code", state: "blocked" }, title: "Blocked child", cwd: "/srv/work/ripple" },
      unseenDone: { address: "unseenDone", created_ms: 30, state: "live", status: { app: "claude-code", state: "done" }, turn: 4, labels: { "herdr.seen": "3" }, title: "Unseen done", cwd: "/srv/work/ripple" },
      seenDone: { address: "seenDone", created_ms: 40, state: "live", status: { app: "claude-code", state: "done" }, turn: 4, labels: { "herdr.seen": "4" }, title: "Seen done", cwd: "/srv/work/ripple" },
      wrk: { address: "wrk", created_ms: 50, state: "live", status: { app: "claude-code", state: "working" }, title: "Working agent", cwd: "/srv/work/ripple" },
      wrkSub: { address: "wrkSub", created_ms: 51, parent: "wrk", state: "live", status: { app: "claude-code", state: "blocked" }, title: "Hidden blocked sub", cwd: "/srv/work/ripple" },
      idl: { address: "idl", created_ms: 60, state: "live", status: { app: "claude-code", state: "idle" }, title: "Idle agent", cwd: "/srv/work/ripple" },
      sh: { address: "sh", created_ms: 70, state: "live", foreground: { name: "bash", cwd: "/srv/work/ripple" } },
    },
  };

  beforeEach(async () => {
    (router.push as jest.Mock).mockClear();
    await act(async () => {
      useSettings.getState().update({ ...DEFAULT_SETTINGS });
      useUi.setState({ folded: {}, selected: undefined, shows: 0, middle: null });
      useAgentOrder.setState({ order: ["m1/unseenDone@30", "m1/blk@20", "m1/pin@10"], changed: {} });
    });
  });

  afterEach(async () => {
    await act(async () => {
      useSettings.getState().update({ ...DEFAULT_SETTINGS });
      useUi.setState({ folded: {}, selected: undefined, shows: 0, middle: null });
      useAgentOrder.setState({ order: [], changed: {} });
    });
  });

  it("shows only top-level blocked and unseen done agents in tree order and hides the rest", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(agentTitles(v)).toEqual(["Pinned done", "Unseen done", "Blocked lead"]);
    expect(v.queryByText("Seen done")).toBeNull();
    expect(v.queryByText("Working agent")).toBeNull();
    expect(v.queryByText("Idle agent")).toBeNull();
    expect(v.queryByLabelText("terminal bash")).toBeNull();
    expect(v.queryByLabelText("sub-agent Blocked child")).toBeNull();
    expect(v.queryByLabelText("sub-agent Hidden blocked sub")).toBeNull();
  });

  it("marks a folded machine by its main agents only, as the desktop: a blocked sub-agent under a done lead isn't 'Needs you'", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const only = { seq: 1, terminals: {
      lead: { address: "lead", created_ms: 10, state: "live", status: { app: "claude-code", state: "done" }, turn: 2, title: "Done lead", cwd: "/srv/work/ripple" },
      kid: { address: "kid", created_ms: 11, parent: "lead", state: "live", status: { app: "claude-code", state: "blocked" }, title: "Blocked kid", cwd: "/srv/work/ripple" },
    } };
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={only as any} />);
    const header = v.getByLabelText(machine.name);
    expect(within(header).queryByLabelText("Needs you")).toBeNull();
    expect(within(header).getByLabelText("Done, not yet seen")).toBeTruthy();
    expect(within(header).getByText(machine.name).props.numberOfLines).toBe(1);
  });

  it("draws the stem and trunk elbows accurately for folded attention rows", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(hasStem(v)).toBe(true);

    const first = within(hangOf(v.getByLabelText("agent Pinned done")));
    expect(first.queryByTestId("tree-v")).toBeTruthy();
    expect(first.queryByTestId("tree-elbow")).toBeTruthy();

    const middle = within(hangOf(v.getByLabelText("agent Unseen done")));
    expect(middle.queryByTestId("tree-v")).toBeTruthy();
    expect(middle.queryByTestId("tree-elbow")).toBeTruthy();

    const last = within(hangOf(v.getByLabelText("agent Blocked lead")));
    expect(last.queryByTestId("tree-v")).toBeNull();
    expect(last.queryByTestId("tree-elbow")).toBeTruthy();

    const calm = {
      seq: 2,
      terminals: {
        idl: { address: "idl", created_ms: 60, state: "live", status: { app: "claude-code", state: "idle" }, title: "Idle agent", cwd: "/srv/work/ripple" },
      },
    };
    await v.rerender(<MachineSection machine={machine} state={{ state: "connected" }} terminals={calm as any} />);
    expect(v.queryAllByLabelText(/^agent /)).toHaveLength(0);
    expect(hasStem(v)).toBe(false);
  });

  it("drops agents as they are answered or marked seen while keeping the machine folded", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(agentTitles(v)).toEqual(["Pinned done", "Unseen done", "Blocked lead"]);

    const updated = {
      seq: 2,
      terminals: {
        ...rich.terminals,
        blk: { ...rich.terminals.blk, status: { app: "claude-code", state: "working" } },
        unseenDone: { ...rich.terminals.unseenDone, labels: { "herdr.seen": "4" } },
      },
    };
    await v.rerender(<MachineSection machine={machine} state={{ state: "connected" }} terminals={updated as any} />);
    expect(useUi.getState().folded.m1).toBe(true);
    expect(agentTitles(v)).toEqual(["Pinned done"]);
  });

  it("hides all agents and removes the stem when foldedAgents is off", async () => {
    await act(async () => {
      useSettings.getState().update({ foldedAgents: false });
      useUi.setState({ folded: { m1: true } });
    });
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(v.queryAllByLabelText(/^agent /)).toHaveLength(0);
    expect(hasStem(v)).toBe(false);
    expect(v.getByLabelText("8 agents")).toBeTruthy();
    expect(within(v.getByLabelText("hilltop-compute")).getAllByLabelText("Needs you").length).toBe(1);
  });

  it("keeps the machine folded when selecting a visible attention agent", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);

    await act(async () => useUi.getState().select("m1/blk"));
    expect(useUi.getState().folded.m1).toBe(true);

    await act(async () => useUi.getState().select("m1/unseenDone"));
    expect(useUi.getState().folded.m1).toBe(true);
  });

  it("unfolds the machine when selecting a hidden agent, a sub-agent, a terminal, or when foldedAgents is off", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);

    for (const key of ["m1/wrk", "m1/idl", "m1/blkSub", "m1/wrkSub", "m1/sh"]) {
      await act(async () => useUi.setState({ folded: { m1: true }, selected: undefined }));
      await act(async () => useUi.getState().select(key));
      expect(useUi.getState().folded.m1).toBeUndefined();
    }

    await act(async () => {
      useSettings.getState().update({ foldedAgents: false });
      useUi.setState({ folded: { m1: true }, selected: undefined });
    });
    await act(async () => useUi.getState().select("m1/blk"));
    expect(useUi.getState().folded.m1).toBeUndefined();

    // show() incrementing shows re-evaluates even when selected is unchanged
    await act(async () => {
      useSettings.getState().update({ foldedAgents: true });
      useUi.setState({ folded: {}, selected: "m1/idl" });
    });
    await act(async () => useUi.getState().toggleFold("m1"));
    expect(useUi.getState().folded.m1).toBe(true);
    await act(async () => useUi.getState().show("m1/idl"));
    expect(useUi.getState().folded.m1).toBeUndefined();

    await v.unmount();
  });

  it("unfolds when a selected hidden agent arrives after the selection was made", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connecting" }} terminals={undefined} />);
    await act(async () => useUi.getState().select("m1/idl"));
    expect(useUi.getState().folded.m1).toBe(true);

    await v.rerender(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(useUi.getState().folded.m1).toBeUndefined();
    expect(v.getByText("Idle agent")).toBeTruthy();

    // an attention agent arriving late still keeps the machine folded
    await act(async () => useUi.setState({ folded: { m1: true }, selected: undefined }));
    await v.rerender(<MachineSection machine={machine} state={{ state: "connecting" }} terminals={undefined} />);
    await act(async () => useUi.getState().select("m1/blk"));
    await v.rerender(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    expect(useUi.getState().folded.m1).toBe(true);
  });

  it("keeps a machine folded when folding it while one of its agents is selected or closing Settings", async () => {
    await act(async () => useUi.setState({ selected: "m1/idl", middle: "settings" }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    await fireEvent.press(v.getByLabelText("hilltop-compute"));
    expect(useUi.getState().folded.m1).toBe(true);

    await act(async () => useUi.getState().setMiddle(null));
    expect(useUi.getState().folded.m1).toBe(true);
    expect(v.queryByText("Idle agent")).toBeNull();
  });

  it("opens the actions sheet when long-pressing a folded attention agent", async () => {
    await act(async () => useUi.setState({ folded: { m1: true } }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={rich as any} />);
    await fireEvent(v.getByLabelText("agent Blocked lead"), "longPress");
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent-actions", params: { machine: "m1", address: "blk" } });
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
      useSettings.getState().update({ ...DEFAULT_SETTINGS });
      useUi.setState({ folded: {}, selected: undefined, shows: 0, middle: null });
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

describe("machine ordering, drag and accessibility", () => {
  const m1 = { id: "hilltop", name: "hilltop" } as any;
  const m2 = { id: "hilltop-compute", name: "hilltop-compute" } as any;
  const m3 = { ...THIS_PHONE };
  const states = {
    hilltop: { state: "connected" as const },
    "hilltop-compute": { state: "connected" as const },
    [THIS_PHONE.id]: { state: "connected" as const },
  };
  const byMachine = {
    hilltop: {
      seq: 1,
      terminals: {
        t1: { address: "t1", created_ms: 100, state: "live", status: { app: "claude-code", state: "idle" }, title: "Ripple", cwd: "/srv/work/ripple" },
      },
    },
    "hilltop-compute": {
      seq: 1,
      terminals: {
        t2: { address: "t2", created_ms: 200, state: "live", status: { app: "claude-code", state: "idle" }, title: "Bench", cwd: "/srv/work/benchmarks" },
      },
    },
  } as any;

  const machineNames = (v: Awaited<ReturnType<typeof render>>) =>
    v.getAllByLabelText(/^machine /).map((n) => String(n.props.accessibilityLabel).replace(/^machine /, ""));

  function LiveMachineList() {
    const machines = useMachines((s) => s.machines);
    return <MachineList machines={machines} states={states} byMachine={byMachine} />;
  }

  beforeEach(async () => {
    (router.push as jest.Mock).mockClear();
    (Haptics.impactAsync as jest.Mock).mockClear();
    await act(async () => {
      useSettings.getState().update({ ...DEFAULT_SETTINGS });
      useUi.setState({ folded: {}, selected: undefined, shows: 0, middle: null });
      useMachines.setState({ machines: [m1, m2, m3], states });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("opens machine details on hold-release without moving, and tap still folds", async () => {
    const v = await render(<LiveMachineList />);
    expect(machineNames(v)).toEqual(["hilltop", "hilltop-compute", "This phone"]);
    expect(v.getByLabelText("hilltop").props.accessibilityHint).toBe(
      "Tap to fold its agents, hold for its details, or hold and drag to reorder",
    );

    const pan = panOf(v.getByLabelText("hilltop"));
    expect(pan.activateAfterLongPress).toBe(350);
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: 3, absoluteY: 100 });
      pan.onDeactivate({ canceled: false });
    });

    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: "/machine-card", params: { machine: "hilltop" } });
    expect(useMachines.getState().machines.map((m) => m.id)).toEqual(["hilltop", "hilltop-compute", THIS_PHONE.id]);

    // tap still folds and unfolds
    await fireEvent.press(v.getByLabelText("hilltop"));
    expect(v.queryByText("Ripple")).toBeNull();
    await fireEvent.press(v.getByLabelText("hilltop"));
    expect(v.getByText("Ripple")).toBeTruthy();
  });

  it("drags a machine with its agents, locks scrolling, ticks haptics, and keeps the dropped order", async () => {
    const v = await render(
      <TreeScrollView testID="tree-scroll">
        <LiveMachineList />
      </TreeScrollView>,
    );
    expect(machineNames(v)).toEqual(["hilltop", "hilltop-compute", "This phone"]);
    expect(v.getByTestId("tree-scroll").props.scrollEnabled).toBe(true);

    const pan = panOf(v.getByLabelText("hilltop"));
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
    expect(useMachines.getState().machines.map((m) => m.id)).toEqual(["hilltop-compute", THIS_PHONE.id, "hilltop"]);
    expect(machineNames(v)).toEqual(["hilltop-compute", "This phone", "hilltop"]);
    expect(v.getByLabelText("agent Ripple")).toBeTruthy();
  });

  it("moves This phone like any machine", async () => {
    const v = await render(<LiveMachineList />);
    const pan = panOf(v.getByLabelText("This phone"));
    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: -140, absoluteY: 40 });
      pan.onDeactivate({ canceled: false });
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(useMachines.getState().machines.map((m) => m.id)).toEqual([THIS_PHONE.id, "hilltop", "hilltop-compute"]);
    expect(machineNames(v)).toEqual(["This phone", "hilltop", "hilltop-compute"]);
  });

  it("with a single machine, dragging cancels without opening details while hold-release still opens details", async () => {
    await act(async () => {
      useMachines.setState({ machines: [m1], states });
    });
    const v = await render(<LiveMachineList />);
    const pan = panOf(v.getByLabelText("hilltop"));

    await act(async () => {
      pan.onActivate();
      pan.onUpdate({ translationX: 0, translationY: 40, absoluteY: 140 });
      pan.onDeactivate({ canceled: false });
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    await act(async () => {
      pan.onActivate();
      pan.onDeactivate({ canceled: false });
    });
    expect(router.push).toHaveBeenCalledWith({ pathname: "/machine-card", params: { machine: "hilltop" } });
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
  });

  it("uses zero Reanimated motion under E Ink and Remove animations, and still moves or opens details", async () => {
    const moving = ["useAnimatedStyle", "useFrameCallback", "useDerivedValue", "withTiming", "withRepeat"] as const;
    const spies = moving.map((name) => jest.spyOn(Reanimated as unknown as Record<string, () => unknown>, name));

    const v = await render(
      <ThemeProvider name="eink">
        <LiveMachineList />
      </ThemeProvider>,
    );
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    // hold-release opens details under E Ink
    const holdPan = panOf(v.getByLabelText("hilltop"));
    await act(async () => {
      holdPan.onActivate();
      holdPan.onDeactivate({ canceled: false });
    });
    expect(router.push).toHaveBeenCalledWith({ pathname: "/machine-card", params: { machine: "hilltop" } });
    (router.push as jest.Mock).mockClear();

    // hold-drag reorders on drop under E Ink
    const dragPan = panOf(v.getByLabelText("This phone"));
    await act(async () => {
      dragPan.onActivate();
      dragPan.onUpdate({ translationX: 0, translationY: -140, absoluteY: 80 });
      dragPan.onDeactivate({ canceled: false });
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(useMachines.getState().machines.map((m) => m.id)).toEqual([THIS_PHONE.id, "hilltop", "hilltop-compute"]);
    expect(machineNames(v)).toEqual(["This phone", "hilltop", "hilltop-compute"]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    // Remove animations on a non-E Ink theme also stays still
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const reduced = await render(
      <ThemeProvider name="mono">
        <LiveMachineList />
      </ThemeProvider>,
    );
    const rPan = panOf(reduced.getByLabelText("hilltop-compute"));
    await act(async () => {
      rPan.onActivate();
      rPan.onUpdate({ translationX: 0, translationY: -80, absoluteY: 100 });
      rPan.onDeactivate({ canceled: false });
    });
    expect(useMachines.getState().machines.map((m) => m.id)).toEqual([THIS_PHONE.id, "hilltop-compute", "hilltop"]);
    expect(machineNames(reduced)).toEqual(["This phone", "hilltop-compute", "hilltop"]);
  });

  it("exposes Move up and Move down accessibility actions on machine headers", async () => {
    const v = await render(<LiveMachineList />);
    expect(v.getByLabelText("hilltop").props.accessibilityActions).toEqual([{ name: "moveDown", label: "Move down" }]);
    expect(v.getByLabelText("hilltop-compute").props.accessibilityActions).toEqual([
      { name: "moveUp", label: "Move up" },
      { name: "moveDown", label: "Move down" },
    ]);
    expect(v.getByLabelText("This phone").props.accessibilityActions).toEqual([{ name: "moveUp", label: "Move up" }]);

    await act(async () => {
      await fireEvent(v.getByLabelText("hilltop"), "accessibilityAction", { nativeEvent: { actionName: "moveDown" } });
    });
    expect(machineNames(v)).toEqual(["hilltop-compute", "hilltop", "This phone"]);

    await act(async () => {
      await fireEvent(v.getByLabelText("This phone"), "accessibilityAction", { nativeEvent: { actionName: "moveUp" } });
    });
    expect(machineNames(v)).toEqual(["hilltop-compute", "This phone", "hilltop"]);
  });
});
