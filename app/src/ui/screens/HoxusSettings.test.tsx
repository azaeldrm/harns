import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert } from "react-native";
import { HarnsBridge } from "harns-bridge";
import { ThemeProvider } from "@/ui/theme";
import { HoxusSettings, hoxusLine, shortKey } from "./HoxusSettings";
import { resetSettingsStatusStores } from "./settings-sections";

jest.mock("expo-router", () => ({ useFocusEffect: () => {} }));
const bridge = HarnsBridge as jest.Mocked<typeof HarnsBridge>;
const A = "a1".repeat(32), B = "b2".repeat(32);
const show = () => render(<ThemeProvider name="mono"><HoxusSettings /></ThemeProvider>);

beforeEach(() => resetSettingsStatusStores());

describe("Allow Hoxus voice control", () => {
  it("offers nothing to turn on without Hoxus", async () => {
    bridge.access.mockReturnValue({ installed: null, pinned: null });
    const view = await show();
    expect(view.getByText("Hoxus isn't installed on this phone")).toBeTruthy();
    expect(view.queryByRole("switch")).toBeNull();
  });

  it("is off until turned on, then shows the key it pinned, and turning it off revokes", async () => {
    bridge.access.mockReturnValue({ installed: A, pinned: null });
    bridge.allow.mockReturnValue({ installed: A, pinned: A });
    bridge.revoke.mockReturnValue({ installed: A, pinned: null });
    const view = await show();
    expect(view.getByRole("switch").props.accessibilityState.checked).toBe(false);
    await fireEvent.press(view.getByRole("switch"));
    expect(view.getByText(`Only the Hoxus signed with key ${shortKey(A)}`)).toBeTruthy();
    await fireEvent.press(view.getByRole("switch"));
    expect(bridge.revoke).toHaveBeenCalledTimes(1);
    expect(view.getByRole("switch").props.accessibilityState.checked).toBe(false);
  });

  it("a Hoxus signed with another key stays refused until the person accepts it", async () => {
    bridge.access.mockReturnValue({ installed: B, pinned: A });
    bridge.allow.mockClear().mockReturnValue({ installed: B, pinned: B });
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const view = await show();
    await fireEvent.press(view.getByLabelText("Allow the installed Hoxus"));
    expect(bridge.allow).not.toHaveBeenCalled();
    await act(async () => { alert.mock.calls[0][2]!.find((b) => b.text === "Allow")!.onPress!(); });
    expect(view.getByText(`Only the Hoxus signed with key ${shortKey(B)}`)).toBeTruthy();
  });

  it("one removed after it was allowed can still be revoked", () => {
    expect(hoxusLine({ installed: null, pinned: A })).toEqual({ line: "Hoxus isn't installed any more", changed: false });
  });
});
