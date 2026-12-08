import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { topStatus } from "@harns/core/model/agents.js";
import { links } from "@/services/links";
import { useUi } from "@/stores";
import { MACHINE_PLUS_ITEMS } from "./machine-plus";
import { MachineSection } from "./MachineTree";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("./context", () => ({ useContextUse: () => null }));
const mockConn = { call: jest.fn(async () => ({ address: "t42" })) };
jest.mock("@/services/links", () => ({ links: { service: jest.fn() } }));
const service = links.service as jest.Mock;

const machine = { id: "m1", name: "homelab-compute" } as any;
const terminals = { seq: 1, terminals: {
  t1: { address: "t1", created_ms: 1, state: "live", status: { app: "claude-code", state: "blocked" }, title: "Spec review", cwd: "/srv/code/murmur" },
  t2: { address: "t2", created_ms: 2, state: "live", status: { app: "claude-code", state: "done" }, title: "Benchmark", cwd: "/srv/code/benchmarks" },
} };

describe("machine header", () => {
  beforeEach(() => act(() => useUi.setState({ folded: {} })));

  it("a tap folds the machine's agents to a count and its most urgent mark; another unfolds them", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    expect(v.queryAllByLabelText(/^agent /).length + v.queryAllByText("Spec review").length).toBeGreaterThan(0);
    await fireEvent.press(v.getByLabelText("homelab-compute"));
    expect(v.queryByText("Spec review")).toBeNull();
    expect(v.getByLabelText("2 agents")).toBeTruthy();
    expect(v.getAllByLabelText("Needs you").length).toBe(1);
    await fireEvent.press(v.getByLabelText("homelab-compute"));
    expect(v.getByText("Spec review")).toBeTruthy();
  });

  it("a long press ticks and opens the machine's details", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent(v.getByLabelText("homelab-compute"), "longPress");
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
    await fireEvent.press(v.getByLabelText("New on homelab-compute"));
    expect(router.push).not.toHaveBeenCalled();
    for (const item of MACHINE_PLUS_ITEMS) expect(v.getByLabelText(item.label)).toBeTruthy();
    await fireEvent.press(v.getByLabelText("Close"));
    expect(v.queryByLabelText("Start on homelab-compute")).toBeNull();
  });

  it("Chat closes the menu and opens New agent on that machine", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on homelab-compute"));
    await fireEvent.press(v.getByLabelText("Chat"));
    expect(v.queryByLabelText("Start on homelab-compute")).toBeNull();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/new", params: { machine: "m1" } });
  });

  it("Terminal starts a shell once, shows busy while starting, then opens it", async () => {
    let resolveRun!: (v: { address: string }) => void;
    mockConn.call.mockImplementation(() => new Promise((r) => { resolveRun = r; }));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on homelab-compute"));
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(v.getByText("Starting…")).toBeTruthy();
    expect(v.getByLabelText("Terminal").props.accessibilityState).toEqual({ disabled: true, busy: true });
    // a second tap while starting does not start another terminal
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(mockConn.call).toHaveBeenCalledTimes(1);
    expect(mockConn.call).toHaveBeenCalledWith("terminal.run", expect.objectContaining({ line: expect.stringContaining("-l"), no_parent: true }));

    await act(async () => { resolveRun({ address: "t42" }); });
    expect(v.queryByLabelText("Start on homelab-compute")).toBeNull();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "m1", address: "t42" } });
    expect(v.getByLabelText("New on homelab-compute").props.accessibilityState).toEqual({ expanded: false, disabled: false, busy: false });
  });

  it("clears busy if starting a terminal fails so the user can retry", async () => {
    mockConn.call.mockRejectedValueOnce(new Error("timeout"));
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    await fireEvent.press(v.getByLabelText("New on homelab-compute"));
    await act(async () => { await fireEvent.press(v.getByLabelText("Terminal")); });
    expect(router.push).not.toHaveBeenCalled();
    expect(v.getByLabelText("Terminal").props.accessibilityState).toEqual({ disabled: false, busy: false });
  });

  it.each(["offline", "incompatible", "connecting"] as const)("disables + when the machine is %s", async (state) => {
    const v = await render(<MachineSection machine={machine} state={{ state }} terminals={terminals as any} />);
    const btn = v.getByLabelText("New on homelab-compute");
    expect(btn.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(btn);
    expect(v.queryByLabelText("Start on homelab-compute")).toBeNull();
  });
});
