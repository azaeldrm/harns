import { fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import { startOver } from "@/storage/mmkv";
import { DamagedScreen } from "./DamagedScreen";

jest.mock("@/storage/mmkv", () => ({ startOver: jest.fn() }));

it("says the settings are damaged, and starts over only when that's confirmed", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {}), shown = jest.fn();
  await render(<DamagedScreen onShown={shown} />);
  expect(shown).toHaveBeenCalled();
  expect(screen.getByText("Settings damaged")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button"));
  expect(startOver).not.toHaveBeenCalled();
  alert.mock.calls[0][2]!.find((b) => b.text === "Start over")!.onPress!();
  expect(startOver).toHaveBeenCalled();
});
