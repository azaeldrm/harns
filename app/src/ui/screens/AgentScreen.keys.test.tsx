import { act, fireEvent, render, within } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { HarnsKeys } from "harns-keys";
import { attachFile } from "@/services/attach-files";
import { pressed } from "@/services/keys";
import { send } from "@/services/send";
import { useMachines, useTerminals } from "@/stores";
import { ENTER_AFTER_MS } from "@/ui/Composer";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
jest.mock("expo-clipboard", () => ({ hasImageAsync: jest.fn(async () => true), getImageAsync: jest.fn(async () => ({ data: "data:image/png;base64,AAAA" })) }));
jest.mock("@/services/attach-files", () => ({ ...jest.requireActual("@/services/attach-files"), attachFile: jest.fn(async () => {}) }));
jest.mock("@/services/send", () => ({ ...jest.requireActual("@/services/send"), send: jest.fn(async () => {}) }));
let mockProgram: string | null = "claude-code";
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => ({ term: { address: "t7", created_ms: 1, state: "live", status: { state: "idle" }, cwd: "/srv/work/ripple", foreground: { argv: ["claude"] } }, program: mockProgram, key: "m1/t7@1", view: { messages: [], meta: {} }, readable: true }),
}));

const key = (k: Parameters<typeof pressed>[0]) => act(async () => { pressed(k); await new Promise((r) => setTimeout(r, ENTER_AFTER_MS + 10)); });
const open = async (text: string) => { const v = await render(<AgentScreen />); await fireEvent.changeText(v.getByLabelText("Message"), text); return v; };
const typed = (v: any) => v.getByLabelText("Message").props.value;
const rows = (v: any) => within(v.getByTestId("command-menu")).getAllByRole("button");
const at = (v: any) => rows(v).findIndex((r: any) => r.props.accessibilityState.selected);

beforeEach(() => {
  jest.clearAllMocks();
  mockProgram = "claude-code";
  jest.mocked(HarnsKeys.hasKeyboard).mockReturnValue(true);
  useMachines.setState({ machines: [{ id: "m1", name: "hilltop" } as any] } as any);
  useTerminals.setState({ byMachine: {} } as any);
});

describe("the skills menu from a hardware keyboard", () => {
  it("the arrows move in it, round its ends, and typing starts it at the first again", async () => {
    const v = await open("/co");
    expect(HarnsKeys.take).toHaveBeenCalledWith("menu", true);
    expect(at(v)).toBe(0);
    await key("menuDown");
    expect(at(v)).toBe(1);
    await key("menuUp"); await key("menuUp");
    expect(at(v)).toBe(rows(v).length - 1);
    await fireEvent.changeText(v.getByLabelText("Message"), "/com");
    expect(at(v)).toBe(0);
  });

  it("Tab and Enter put the chosen one in the box, sending nothing", async () => {
    for (const k of ["menuPick", "menuEnter"] as const) {
      const v = await open("/compac");
      await key(k);
      expect(typed(v)).toBe("/compact ");
      expect(v.queryByTestId("command-menu")).toBeNull();
      expect(send).not.toHaveBeenCalled();
      await v.unmount();
    }
  });

  it("Enter on a command already typed in full sends it", async () => {
    const v = await open("/compact");
    await key("menuEnter");
    expect(send).toHaveBeenCalledWith(mockConn, expect.objectContaining({ text: "/compact" }));
    expect(typed(v)).toBe("");
  });

  it("a tap on one puts it in the box", async () => {
    const v = await open("/compac");
    await fireEvent.press(within(v.getByTestId("command-menu")).getByLabelText("/compact"));
    expect(typed(v)).toBe("/compact ");
  });

  it("closes once the word is finished, mid-message slashes, and plain text; no harness, no menu", async () => {
    const v = await open("/compac");
    expect(v.getByTestId("command-menu")).toBeTruthy();
    for (const text of ["/compact ", "look at /etc", "hello", ""]) {
      await fireEvent.changeText(v.getByLabelText("Message"), text);
      expect(v.queryByTestId("command-menu")).toBeNull();
    }
    await v.unmount();
    mockProgram = null;
    expect((await open("/")).queryByTestId("command-menu")).toBeNull();
  });

  it("shows no chosen row without a keyboard", async () => {
    jest.mocked(HarnsKeys.hasKeyboard).mockReturnValue(false);
    expect(at(await open("/co"))).toBe(-1);
  });
});

it("Ctrl+V attaches the clipboard's image beside the agent", async () => {
  await open("");
  await key("paste");
  expect(Clipboard.getImageAsync).toHaveBeenCalled();
  expect(attachFile).toHaveBeenCalledWith("m1", "t7", expect.objectContaining({ base64: "AAAA", isImage: true }));
});

it("takes the chat's keys while its chat shows, and leaves the terminal its own", async () => {
  await open("");
  expect(HarnsKeys.take).toHaveBeenCalledWith("scroll", true);
  await key("terminal");
  expect(HarnsKeys.take).toHaveBeenCalledWith("scroll", false);
});
