import { act, fireEvent, render } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { topStatus } from "@harns/core/model/agents.js";
import { useUi } from "@/stores";
import { MachineSection } from "./MachineTree";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: "medium" } }));
jest.mock("./context", () => ({ useContextUse: () => null }));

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
    await act(async () => { fireEvent.press(v.getByLabelText("homelab-compute")); });
    expect(v.queryByText("Spec review")).toBeNull();
    expect(v.getByLabelText("2 agents")).toBeTruthy();
    expect(v.getAllByLabelText("Needs you").length).toBe(1);
    await act(async () => { fireEvent.press(v.getByLabelText("homelab-compute")); });
    expect(v.getByText("Spec review")).toBeTruthy();
  });

  it("a long press ticks and opens the machine's details", async () => {
    const v = await render(<MachineSection machine={machine} state={{ state: "connected" }} terminals={terminals as any} />);
    fireEvent(v.getByLabelText("homelab-compute"), "longPress");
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
    const { StyleSheet } = require("react-native");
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
