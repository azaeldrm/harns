import { act, fireEvent, render } from "@testing-library/react-native";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";
import { NewAgentScreen } from "./NewAgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({ machine: "a" }) }));

/** A machine whose program probe answers when the test says so. */
const machine = () => {
  const waiting: ((v: unknown) => void)[] = [];
  return { conn: { call: jest.fn(() => new Promise((r) => { waiting.push(r); })) }, answer: (programs: string) => act(async () => { waiting.shift()!({ stdout: btoa(programs) }); }) };
};
const link = (id: string, state: "connected" | "connecting") => act(async () => { useMachines.getState().setState(id, state); });

describe("New agent as links come and go", () => {
  const a = machine(), b = machine();
  beforeEach(() => {
    jest.spyOn(links, "service").mockImplementation((id) => ({ a, b })[id as "a" | "b"] as never);
    useMachines.setState({ machines: [{ id: "a", name: "alpha" }, { id: "b", name: "beta" }] as never, states: { a: { state: "connected" }, b: { state: "connected" } } });
    useTerminals.setState({ byMachine: { a: { seq: 1, terminals: { t1: { address: "t1", cwd: "/srv/work/x" } } } } } as never);
  });

  it("keeps the folder picked when the link drops and comes back", async () => {
    const v = await render(<NewAgentScreen />);
    await fireEvent.press(v.getByLabelText("Choose folder"));
    await fireEvent.press(await v.findByLabelText("pick /srv/work/x"));
    expect(v.getByLabelText("Choose folder")).toHaveTextContent("x");
    await link("a", "connecting");
    await link("a", "connected");
    expect(v.getByLabelText("Choose folder")).toHaveTextContent("x");
    await fireEvent.press(v.getByLabelText("Choose machine"));
    await fireEvent.press(await v.findByLabelText("pick beta"));
    expect(v.getByLabelText("Choose folder")).toHaveTextContent("Folder");
  });

  it("ignores the answer of a machine no longer chosen", async () => {
    const late = machine(), now = machine();
    jest.spyOn(links, "service").mockImplementation((id) => (id === "a" ? late : now) as never);
    const v = await render(<NewAgentScreen />);
    await fireEvent.press(v.getByLabelText("Choose machine"));
    await fireEvent.press(await v.findByLabelText("pick beta"));
    await now.answer("claude codex");
    await late.answer("pi");
    await fireEvent.press(v.getByLabelText("Choose agent"));
    expect(await v.findByLabelText("pick Codex")).toBeEnabled();
    expect(v.getByLabelText("pick Pi")).toBeDisabled();
  });

  it("on This phone lists only what's installed, and opens an agent harns doesn't know in a terminal, without a task", async () => {
    useMachines.setState({ machines: [{ id: "a", name: "This phone", local: true }] as never, states: { a: { state: "connected" } } });
    const phone = machine();
    jest.spyOn(links, "service").mockImplementation(() => phone as never);
    const v = await render(<NewAgentScreen />);
    await phone.answer("pi\nown:crush\nown:npm\n");
    await fireEvent.press(v.getByLabelText("Choose agent"));
    expect(await v.findByLabelText("pick Pi")).toBeEnabled();
    expect(v.queryByLabelText("pick Codex")).toBeNull();
    expect(v.queryByLabelText("pick npm")).toBeNull();
    await fireEvent.press(v.getByLabelText("pick crush"));
    expect(v.queryByTestId("composer-box")).toBeNull();
    expect(v.getByLabelText("Open crush")).toBeDisabled(); // no folder yet
    await fireEvent.press(v.getByLabelText("Choose folder"));
    await fireEvent.press(await v.findByLabelText("pick ~"));
    await fireEvent.press(v.getByLabelText("Open crush"));
    expect(phone.conn.call).toHaveBeenLastCalledWith("terminal.run", expect.objectContaining({ line: expect.stringContaining("crush") }));
  });

  it("starts with Pi on This phone, and doesn't keep it for another machine", async () => {
    useMachines.setState({ machines: [{ id: "a", name: "This phone", local: true }, { id: "b", name: "beta" }] as never });
    const v = await render(<NewAgentScreen />);
    expect(v.getByLabelText("Choose agent")).toHaveTextContent("Pi");
    await fireEvent.press(v.getByLabelText("Choose machine"));
    await fireEvent.press(await v.findByLabelText("pick beta"));
    expect(v.getByLabelText("Choose agent")).toHaveTextContent("Claude Code");
  });
});
