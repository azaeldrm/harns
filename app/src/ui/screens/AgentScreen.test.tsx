import { act, fireEvent, render } from "@testing-library/react-native";
import { useAttachments } from "@/stores/attachments";
import { useMachines, useTerminals } from "@/stores";
import { viewing } from "@/services/viewing";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
// the drawer's gesture needs the native gesture root; its own tests cover where a drag settles
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
// a send that stays on its way until the test lets it finish (a slow link)
let mockFinish: () => void = () => {};
jest.mock("@/services/send", () => ({ ...jest.requireActual("@/services/send"), send: jest.fn(() => new Promise<string>((r) => { mockFinish = () => r("typed"); })) }));
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => ({ term: { address: "t7", created_ms: 1, state: "live", status: { state: "idle" }, cwd: "/w", foreground: { argv: ["claude"] } }, program: "claude-code", key: "m1/t7@1", view: { messages: [], meta: {} }, readable: true }),
}));

describe("sending from the chat", () => {
  beforeEach(() => {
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
});
