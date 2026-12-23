import { render } from "@testing-library/react-native";
import { useMachines } from "@/stores";
import { THIS_PHONE } from "@/stores/machines";
import { MachinesSettings } from "./MachinesSettings";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

it("This phone can be moved, but has no host key to re-pin and can't be forgotten", async () => {
  useMachines.setState({ machines: [{ ...THIS_PHONE, id: "hilltop", name: "hilltop", local: undefined }, THIS_PHONE], states: {} });
  const v = await render(<MachinesSettings />);
  expect(v.getByLabelText("Move This phone up")).toBeTruthy();
  expect(v.getByLabelText("Re-pin hilltop")).toBeTruthy();
  expect(v.queryByLabelText("Re-pin This phone")).toBeNull();
  expect(v.queryByLabelText("Forget This phone")).toBeNull();
});
