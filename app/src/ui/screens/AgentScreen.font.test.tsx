import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { applyRead, blankSession, parseReader } from "@harns/core/model/chat/session.js";
import { workState } from "@harns/core/model/orb-states.js";
import { useMachines, useTerminals } from "@/stores";
import { ThemeProvider } from "@/ui/theme";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
const enc = encodeURIComponent;
const mockView = (() => {
  const s = blankSession();
  applyRead(s, parseReader([
    `PATH|${enc("/x.jsonl")}`,
    `S|${enc(JSON.stringify({ at: 1, p: 1 }))}`,
    `M|user|final|${enc("Is the last point clipped?")}`,
    `C|c1|${enc(JSON.stringify({ k: "shell", t: "Bash", d: "rg elevationChart" }))}`,
    `O|c1|${enc("web/main.js:12")}`,
    `M|assistant|final|${enc("Yes. See [notes](<docs/elevation.md>).")}`,
    `S|${enc(JSON.stringify({ at: 18, id: "r1", out: 528 }))}`,
    `M|user|final|${enc("<hc>t9 exited (signal 1)</hc>")}`,
    `M|user|final|${enc('<hc from="t2 worker">Tests pass</hc>')}`,
  ].join("\n") + "\n"));
  return { messages: s.messages, meta: { model: "claude-opus-5-5" } };
})();
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => ({ term: { address: "t7", created_ms: 1, state: "live", status: { state: "working", msg: "Checking the edge" }, cwd: "/w/harns", foreground: { argv: ["claude"] }, title: "Fix the chart" }, program: "claude-code", key: "m1/t7@1", view: mockView, readable: true }),
}));

/** The words drawn (or typed, or waiting to be) by every element whose own style names a `family` face. */
function inFace(node: any, family: RegExp, found: string[] = []): string[] {
  if (!node || typeof node === "string") return found;
  const words = (n: any): string => (typeof n === "string" ? n : (n?.children ?? []).map(words).join(""));
  const face = (StyleSheet.flatten(node.props?.style) as { fontFamily?: string } | undefined)?.fontFamily;
  if (face && family.test(face)) found.push(words(node) || node.props.value || node.props.placeholder || "");
  for (const child of node.children ?? []) inFace(child, family, found);
  return found;
}

describe("the chat's fonts", () => {
  beforeEach(() => {
    useMachines.setState({ machines: [{ id: "m1", name: "homelab" } as any] } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: {} } } } as any);
  });
  const show = () => render(<ThemeProvider name="mono" font="Serif" chatFont="Geist"><AgentScreen /></ThemeProvider>);

  it("everything under the header is in the Chat font; the header and its chips stay in the App font", async () => {
    const v = await show();
    await fireEvent.press(v.getByLabelText("Ran 1 command"));
    const tree = v.toJSON();
    // nothing else is in the App font, whatever rows the conversation holds
    expect(inFace(tree, /^serif$/)).toEqual(["Fix the chart", "homelab", "harns"]);
    expect(inFace(tree, /^Geist_/)).toEqual(expect.arrayContaining([
      "Ran 1 command", "Checking the edge…", "528 tokens", "elevation.md", "t9 exited (signal 1)", "From worker", "Tests pass", "Reply…",
    ]));
    // weights keep their faces, and a call's output stays monospace
    expect(inFace(tree, /^Geist_500Medium$/)).toContain("Bash rg elevationChart");
    expect(inFace(tree, /^GeistMono_400Regular$/)).toEqual(["web/main.js:12"]);
  });

  it("the working line wears this agent's orb, as the tree does", async () => {
    const v = await show();
    expect(v.getByLabelText(`orb ${workState("m1/t7")}`)).toBeTruthy();
  });

  it("the sheets opened under the header are in it too", async () => {
    const v = await show();
    await fireEvent.press(v.getByLabelText(/^Model /));
    expect(inFace(v.toJSON(), /^serif$/)).toEqual(["Fix the chart", "homelab", "harns"]);
    expect(inFace(v.toJSON(), /^Geist_/)).toEqual(expect.arrayContaining([expect.stringMatching(/^Model · /)]));
  });
});
