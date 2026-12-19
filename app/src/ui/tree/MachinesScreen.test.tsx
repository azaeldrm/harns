import { act, render } from "@testing-library/react-native";
import { useMachines, useTerminals } from "@/stores";
import { MachinesScreen } from "./MachinesScreen";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("./branches", () => ({ useBranches: () => ({}) }));
jest.mock("./context", () => ({ useContextReader: jest.fn(), useContextUse: () => null }));

beforeEach(async () => {
  await act(async () => {
    useMachines.setState({ machines: [{ id: "m1", name: "homelab-compute" } as any], states: { m1: { state: "connected" } } });
    useTerminals.setState({ byMachine: {} });
  });
});

describe("MachinesScreen", () => {
  it("renders the machines list without the removed usage strip", async () => {
    const v = await render(<MachinesScreen />);
    expect(v.getByLabelText("Machines")).toBeTruthy();
    expect(v.getByText("homelab-compute")).toBeTruthy();
    expect(v.queryByLabelText("Usage strip")).toBeNull();
    expect(v.queryByLabelText("Tokens today")).toBeNull();
  });
});
