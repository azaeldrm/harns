import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { NewAgentScreen } from "./NewAgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));

describe("New agent", () => {
  it("uses the chat's own box, at the bottom, with only the text and send in it", async () => {
    const view = await render(<NewAgentScreen />);
    const box = view.getByTestId("composer-box");
    expect(box).toBeTruthy();
    expect(view.queryByLabelText("Attach")).toBeNull(); // nothing to attach to before the agent exists
    expect(view.queryByLabelText("Choose machine")).toBeTruthy();
    // the choices sit above the box, not in it: choosing them can't change its size
    const inBox = (label: string) => { let n: any = view.getByLabelText(label); while (n) { if (n === box) return true; n = n.parent; } return false; };
    for (const label of ["Choose machine", "Choose folder", "Choose agent"]) expect(inBox(label)).toBe(false);
    expect(inBox("Start")).toBe(true);
    expect(StyleSheet.flatten(view.getByTestId("new-agent-pick").props.style).flexDirection).toBe("row");
  });
  it("can't start without a task and a folder", async () => {
    const view = await render(<NewAgentScreen />);
    await fireEvent.changeText(view.getByLabelText("Task"), "Fix the tests");
    expect(view.getByLabelText("Start").props.accessibilityState?.disabled ?? view.getByLabelText("Start").props.disabled).toBeTruthy();
  });
  it("Hermes asks for no folder: its chip goes once it's the agent", async () => {
    const view = await render(<NewAgentScreen />);
    expect(view.queryByLabelText("Choose folder")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Choose agent"));
    await fireEvent.press(await view.findByLabelText("pick Hermes"));
    expect(view.queryByLabelText("Choose folder")).toBeNull();
  });
  it("shows a moving mark: the logo in its working (fading) motion, or in Monochrome the shaping orb", async () => {
    const view = await render(<NewAgentScreen />);
    expect(view.queryByLabelText("harns, agents working") ?? view.queryByLabelText("orb shaping")).toBeTruthy();
  });
});
