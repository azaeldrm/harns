import { act, fireEvent, render } from "@testing-library/react-native";
import { useAttachments } from "@/stores/attachments";
import { useMachines, useTerminals } from "@/stores";
import { viewing } from "@/services/viewing";
import type { ColorTheme } from "@/stores/settings";
import { ThemeProvider } from "@/ui/theme";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
// the drawer's gesture needs the native gesture root; its own tests cover where a drag settles
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
// a send that stays on its way until the test lets it finish (a slow link)
let mockFinish: () => void = () => {};
jest.mock("@/services/send", () => ({ ...jest.requireActual("@/services/send"), send: jest.fn(() => new Promise<string>((r) => { mockFinish = () => r("typed"); })) }));
// what the session hook gives: a test changes it and renders again
const mockIdle = { state: "idle" } as { state: string; msg?: string };
let mockGone = false;
let mockSession: { key: string; status: typeof mockIdle; view: { messages: unknown[]; meta: object } };
const mockStart = () => { mockSession = { key: "m1/t7@1", status: mockIdle, view: { messages: [], meta: {} } }; };
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => mockGone ? { term: undefined, program: null, key: "", view: undefined, readable: false } : ({ term: { address: "t7", created_ms: 1, state: "live", status: mockSession.status, cwd: "/w", foreground: { argv: ["claude"] } }, program: "claude-code", key: mockSession.key, view: mockSession.view, readable: true }),
}));

describe("sending from the chat", () => {
  beforeEach(() => {
    mockStart();
    useMachines.setState({ machines: [{ id: "m1", name: "homelab" } as any] } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: {} } } } as any);
    useAttachments.setState({ bySession: { "m1/t7@1": [{ name: "a.png", path: "/up/a.png", uploading: false }] }, paste: {} } as any);
  });

  it("marks its conversation as on screen while open, so no notification is posted for it", async () => {
    const v = await render(<AgentScreen />);
    expect(viewing.get()).toBe("m1/t7");
    await act(async () => { await v.unmount(); });
    expect(viewing.get()).toBeNull();
  });

  it("⋯ has its pages, then what a long press on the home screen offers, less Open chat / Open terminal", async () => {
    const v = await render(<AgentScreen />);
    await fireEvent.press(v.getByLabelText("More"));
    for (const label of ["Files", "Changes", "Pull request", "Interrupt", "Pin to top", "Rename", "Copy folder path", "New session here", "Close session"]) expect(v.getByLabelText(label)).toBeTruthy();
    expect(v.queryByLabelText("Open chat")).toBeNull();
    expect(v.queryByLabelText("Open terminal")).toBeNull();
    await fireEvent.press(v.getByLabelText("Rename"));
    expect(v.getByLabelText("New name").props.value).toBeTruthy();
  });

  it("a file attached while a send is on its way stays for the next message", async () => {
    const v = await render(<AgentScreen />);
    await fireEvent.changeText(v.getByLabelText("Message"), "look at this");
    await fireEvent.press(v.getByLabelText("Send"));
    // attached during the slow send
    await act(() => useAttachments.getState().add("m1/t7@1", { name: "b.png", path: "/up/b.png", uploading: false }));
    await act(async () => { mockFinish(); });
    expect((useAttachments.getState().bySession["m1/t7@1"] ?? []).map((a) => a.name)).toEqual(["b.png"]);
  });

  it("scrolled up, the conversation holds its place; at the newest message, and on sending, it doesn't", async () => {
    const v = await render(<AgentScreen />);
    const scroll = (y: number) => fireEvent.scroll(v.getByLabelText("Conversation"), { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 700 } } });
    const holds = () => Boolean(v.getByLabelText("Conversation").props.maintainVisibleContentPosition);
    expect(holds()).toBe(false);
    await scroll(600);
    expect(holds()).toBe(true);
    await scroll(0);
    expect(holds()).toBe(false);
    await scroll(600);
    await fireEvent.changeText(v.getByLabelText("Message"), "next");
    await fireEvent.press(v.getByLabelText("Send"));
    expect(holds()).toBe(false);
    expect(v.getByText("Sending…")).toBeTruthy();
    await act(async () => { mockFinish(); });
    expect(v.getByText("Waiting for the agent to take it")).toBeTruthy();
  });

  it("shows Compacting conversation… when /compact is sent and clears once the compaction row arrives", async () => {
    useAttachments.setState({ bySession: {}, paste: {} } as any);
    const v = await render(<ThemeProvider name="mono"><AgentScreen /></ThemeProvider>);
    await fireEvent.changeText(v.getByLabelText("Message"), "/compact");
    await fireEvent.press(v.getByLabelText("Send"));
    expect(v.getByText("Compacting conversation…")).toBeTruthy();
    await act(async () => { mockFinish(); });
    expect(v.getByText("Compacting conversation…")).toBeTruthy();
    mockSession = {
      ...mockSession,
      view: { messages: [{ kind: "compact", text: "Conversation compacted · 131k → 15k" }], meta: {} },
    };
    await v.rerender(<ThemeProvider name="mono"><AgentScreen /></ThemeProvider>);
    expect(v.queryByText("Compacting conversation…")).toBeNull();
    expect(v.getByText("Conversation compacted · 131k → 15k")).toBeTruthy();
  });
});

describe("the chat under E Ink", () => {
  beforeEach(() => {
    mockStart();
    useMachines.setState({ machines: [{ id: "m1", name: "homelab" } as any] } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: {} } } } as any);
    useAttachments.setState({ bySession: {}, paste: {} } as any);
    jest.useFakeTimers();
  });
  afterEach(() => { jest.useRealTimers(); });
  const screen = (name: ColorTheme) => <ThemeProvider name={name}><AgentScreen /></ThemeProvider>;
  const said = (...texts: string[]) => texts.map((text, i) => ({ id: `m${i}`, kind: "message", role: "assistant", phase: "", text }));
  const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  it("changes its messages and status line at most once a second, ending on the latest", async () => {
    const v = await render(screen("eink"));
    mockSession = { ...mockSession, status: { state: "working", msg: "Reading" }, view: { messages: said("one"), meta: {} } };
    await v.rerender(screen("eink"));
    expect(v.getByText("one")).toBeTruthy();
    expect(v.getByText("Reading…")).toBeTruthy();
    await wait(100);
    mockSession = { ...mockSession, status: { state: "working", msg: "Running tests" }, view: { messages: said("one", "two"), meta: {} } };
    await v.rerender(screen("eink"));
    expect(v.queryByText("two")).toBeNull();
    expect(v.queryByText("Running tests…")).toBeNull();
    await wait(1000);
    expect(v.getByText("two")).toBeTruthy();
    expect(v.getByText("Running tests…")).toBeTruthy();
  });

  it("never holds back another session at the same address, or what was just sent", async () => {
    const v = await render(screen("eink"));
    mockSession = { ...mockSession, view: { messages: said("the old one"), meta: {} } };
    await v.rerender(screen("eink"));
    await wait(100);
    mockSession = { ...mockSession, key: "m1/t7@2", view: { messages: said("the new one"), meta: {} } };
    await v.rerender(screen("eink"));
    expect(v.queryByText("the old one")).toBeNull();
    expect(v.getByText("the new one")).toBeTruthy();
    await fireEvent.changeText(v.getByLabelText("Message"), "hello there");
    await fireEvent.press(v.getByLabelText("Send"));
    expect(v.getByText("hello there")).toBeTruthy();
    await act(async () => { mockFinish(); });
  });

  it("is as live as before in the other themes", async () => {
    const v = await render(screen("mono"));
    for (const texts of [["one"], ["one", "two"]]) {
      mockSession = { ...mockSession, view: { messages: said(...texts), meta: {} } };
      await v.rerender(screen("mono"));
      expect(v.getByText(texts.at(-1)!)).toBeTruthy();
    }
  });
});

describe("an agent that isn't listed", () => {
  afterEach(() => { mockGone = false; });

  it("is being connected to while its machine's link comes up, and gone once that is up without it", async () => {
    mockStart();
    mockGone = true;
    useMachines.setState({ machines: [{ id: "m1", name: "homelab" } as any], states: { m1: { state: "connecting" } } } as any);
    const v = await render(<AgentScreen />);
    expect(v.getByText("Connecting to homelab…")).toBeTruthy();
    await act(async () => { useMachines.setState({ states: { m1: { state: "connected" } } } as any); });
    expect(v.getByText("This agent is gone.")).toBeTruthy();
  });
});
