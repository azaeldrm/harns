import { render } from "@testing-library/react-native";
import { useMachines, useTerminals } from "@/stores";
import { AgentActionsSheet } from "./AgentActionsSheet";

jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ machine: "m1", address: mockAddress }), router: { back: jest.fn(), replace: jest.fn() } }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@/services/links", () => ({ links: { service: () => ({ conn: { call: jest.fn(async () => ({})) } }) } }));
let mockAddress = "t1";

const agent = (address: string, extra: object = {}) => ({ address, status: { app: "claude-code", state: "idle" }, cwd: "/srv/code/harns", title: "Claude Code - Revamp", labels: {}, ...extra });

beforeEach(() => {
  useMachines.setState({ machines: [{ id: "m1", name: "homelab-compute" } as any] });
  useTerminals.setState({ byMachine: { m1: { terminals: { t1: agent("t1"), t2: agent("t2", { parent: "t1" }) } } } } as any);
});

describe("an agent's long-press menu (the desktop's, from core)", () => {
  it("offers the desktop's items the phone can do, in its groups", async () => {
    mockAddress = "t1";
    const view = await render(<AgentActionsSheet />);
    for (const label of ["Open chat", "Open terminal", "Interrupt", "Pin to top", "Rename", "Copy folder path", "New session here", "Close session"]) {
      expect(view.getByLabelText(label)).toBeTruthy();
    }
    expect(view.queryByLabelText("Peek")).toBeNull();
    expect(view.queryByLabelText("Send a message")).toBeNull();
  });
  it("a sub-agent gets talking and closing only, as on the desktop", async () => {
    mockAddress = "t2";
    const view = await render(<AgentActionsSheet />);
    expect(view.getByLabelText("Interrupt")).toBeTruthy();
    expect(view.getByLabelText("Close session")).toBeTruthy();
    expect(view.queryByLabelText("Pin to top")).toBeNull();
    expect(view.queryByLabelText("Open chat")).toBeNull();
  });
});
