import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { NewAgentScreen } from "./NewAgentScreen";

jest.mock("expo-router", () => ({ router: { back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));

describe("New agent", () => {
  it("keeps the send button beside the chips (they wrap; it doesn't move)", async () => {
    const view = await render(<NewAgentScreen />);
    const pick = StyleSheet.flatten(view.getByTestId("new-agent-pick").props.style);
    expect(pick.flexDirection).toBe("row");
    expect(pick.alignItems).toBe("flex-end");
    const send = StyleSheet.flatten(view.getByTestId("new-agent-send").props.style);
    expect([send.width, send.height]).toEqual([40, 40]);
  });
  it("can't start without a task and a folder", async () => {
    const view = await render(<NewAgentScreen />);
    expect(view.getByLabelText("Start").props.accessibilityState?.disabled ?? view.getByLabelText("Start").props.disabled).toBeTruthy();
  });
});
