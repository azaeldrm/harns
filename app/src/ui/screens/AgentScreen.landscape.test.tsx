import { act, fireEvent, render, within } from "@testing-library/react-native";
import { Dimensions, StyleSheet } from "react-native";
import { useAttachments } from "@/stores/attachments";
import { useMachines, useTerminals } from "@/stores";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
jest.mock("@/ui/terminal/TerminalPane", () => ({ TerminalPane: () => null }));
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
const mockTerm = { address: "t7", created_ms: 1, state: "live", status: { state: "blocked" }, cwd: "/srv/work/ripple", foreground: { argv: ["claude"] } };
const mockView = { messages: [], meta: {} };
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => ({ term: mockTerm, program: "claude-code", key: "m1/t7@1", view: mockView, readable: true }),
}));

const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
const size = (width: number, height: number) => { const d = { width, height, scale: 3, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
const turn = (width: number, height: number) => act(async () => { size(width, height); });
const chips = ["machine hilltop-compute", "ripple", "Chat", "Terminal"];

describe("the agent screen on its side", () => {
  beforeEach(() => {
    useMachines.setState({ machines: [{ id: "m1", name: "hilltop-compute" } as any] } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: {} } } } as any);
    useAttachments.setState({ bySession: {}, paste: {} } as any);
  });
  afterAll(() => { Dimensions.set(was); });
  const oneRow = (v: any) => StyleSheet.flatten(v.getByTestId("composer-body").props.style)?.flexDirection === "row";

  it("upright: the chips and the toggle have their own row, and the composer two", async () => {
    size(412, 915);
    const v = await render(<AgentScreen />);
    expect(v.queryByTestId("header-chips")).toBeNull();
    for (const label of chips) expect(v.getByLabelText(label)).toBeTruthy();
    expect(oneRow(v)).toBe(false);
  });

  it("on its side: they're in the top bar, once, and the composer is one row", async () => {
    size(915, 412);
    const v = await render(<AgentScreen />);
    const bar = within(v.getByTestId("header-chips"));
    for (const label of chips) {
      expect(bar.getByLabelText(label)).toBeTruthy();
      expect(v.getAllByLabelText(label)).toHaveLength(1);
    }
    // the question's card in the chat says it too
    expect(bar.getByLabelText("Needs you")).toBeTruthy();
    expect(oneRow(v)).toBe(true);
  });

  it("turning it switches at once and keeps what's typed; the terminal has the same top bar", async () => {
    size(412, 915);
    const v = await render(<AgentScreen />);
    await fireEvent.changeText(v.getByLabelText("Message"), "half a thought");
    await turn(915, 412);
    expect(v.getByTestId("header-chips")).toBeTruthy();
    expect(v.getByLabelText("Message").props.value).toBe("half a thought");
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(v.queryByTestId("composer")).toBeNull();
    expect(within(v.getByTestId("header-chips")).getByLabelText("Chat")).toBeTruthy();
    await turn(412, 915);
    expect(v.queryByTestId("header-chips")).toBeNull();
    await fireEvent.press(v.getByLabelText("Chat"));
    expect(v.getByLabelText("Message").props.value).toBe("half a thought");
  });

  it("an upright phone's split screen, wider than tall but narrow, keeps the upright layout", async () => {
    size(412, 400);
    const v = await render(<AgentScreen />);
    expect(v.queryByTestId("header-chips")).toBeNull();
    expect(oneRow(v)).toBe(false);
  });
});
