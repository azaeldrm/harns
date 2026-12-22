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

  const flat = (el: any) => StyleSheet.flatten(el.props.style);
  /** The side padding of the conversation and of the composer: one column. */
  const pads = (v: any) => [StyleSheet.flatten(v.getByLabelText("Conversation").props.contentContainerStyle).paddingHorizontal, flat(v.getByTestId("composer")).paddingHorizontal];

  it("an upright phone keeps its 16 px gutters", async () => {
    size(412, 915);
    const v = await render(<AgentScreen />);
    expect(pads(v)).toEqual([16, 16]);
  });

  it("a tablet, either way up, centres the conversation and the composer in one 740 px column", async () => {
    size(1280, 800);
    const v = await render(<AgentScreen />);
    expect(pads(v)).toEqual([270, 270]);
    await turn(800, 1280);
    expect(pads(v)).toEqual([30, 30]);
    // a narrow split screen on it is a phone's width
    await turn(420, 800);
    expect(pads(v)).toEqual([16, 16]);
  });

  it("a tablet on its side keeps the chips' own row and the composer's two", async () => {
    size(1280, 800);
    const v = await render(<AgentScreen />);
    expect(v.queryByTestId("header-chips")).toBeNull();
    expect(v.getByLabelText("machine hilltop-compute")).toBeTruthy();
    expect(oneRow(v)).toBe(false);
  });

  it("the top bar, its chips and its menu keep to the column, the chat's or the terminal's", async () => {
    size(1280, 800);
    const v = await render(<AgentScreen />);
    const bar = () => { const { paddingLeft, paddingRight } = flat(v.getByTestId("top-bar")); return [paddingLeft, paddingRight]; };
    // the back arrow's and ⋯'s icons, inset in their buttons, line up with the column's 270
    expect(bar()).toEqual([254, 258]);
    expect(flat(v.getByTestId("chip-row")).paddingHorizontal).toBe(270);
    await fireEvent.press(v.getByLabelText("Terminal"));
    expect(bar()).toEqual([254, 258]);
    await fireEvent.press(v.getByLabelText("Chat")); // the view is remembered
    await fireEvent.press(v.getByLabelText("More"));
    expect(flat(v.getAllByLabelText("More").find((x: any) => flat(x)?.position === "absolute")).right).toBe(264);
    await turn(915, 412);
    expect(bar()).toEqual([71.5, 75.5]);
    await turn(412, 915);
    expect(bar()).toEqual([0, 4]);
    expect(flat(v.getByTestId("chip-row")).paddingHorizontal).toBe(16);
  });

  it("an upright phone's split screen, wider than tall but narrow, keeps the upright layout", async () => {
    size(412, 400);
    const v = await render(<AgentScreen />);
    expect(v.queryByTestId("header-chips")).toBeNull();
    expect(oneRow(v)).toBe(false);
  });
});
