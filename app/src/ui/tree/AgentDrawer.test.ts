jest.mock("react-native-gesture-handler", () => ({ GestureDetector: ({ children }: any) => children, usePanGesture: () => ({}) }));
import { settlesOpen } from "./AgentDrawer";

describe("where a released drag settles", () => {
  it("opens past a third of the drawer, closes short of it", () => {
    expect(settlesOpen(140, 400, 0)).toBe(true);
    expect(settlesOpen(120, 400, 0)).toBe(false);
  });
  it("a flick wins over the distance, either way", () => {
    expect(settlesOpen(40, 400, 900)).toBe(true);
    expect(settlesOpen(380, 400, -900)).toBe(false);
  });
});
