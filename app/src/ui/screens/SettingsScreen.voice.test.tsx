import { act, fireEvent, render } from "@testing-library/react-native";
import { useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { emit } from "@/testing/harns-voice-mock";
import { SettingsScreen, modelLine } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));

beforeEach(() => useSettings.getState().update({ ...DEFAULT_SETTINGS }));
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings › Voice input", () => {
  const { HarnsVoice } = require("harns-voice");
  const { Alert } = require("react-native");
  const size = 619_628_096;
  const model = (o: object) => ({ status: "absent", percent: 0, problem: null, bytes: 0, size, ...o });
  afterEach(() => HarnsVoice.modelState.mockReturnValue(model({})));

  it("send as soon as it's written: off by default, a tap turns it on", async () => {
    const v = await render(<SettingsScreen />);
    expect(useSettings.getState().voiceAfter).toBe("box");
    await press(v, "Send as soon as it's written");
    expect(useSettings.getState().voiceAfter).toBe("send");
  });

  it("says where the model is", () => {
    expect(modelLine(model({}) as any)).toBe("Not downloaded · 620 MB");
    expect(modelLine(model({ status: "downloading", percent: 42, bytes: 260_000_000 }) as any)).toBe("Downloading 42% · 260 MB of 620 MB");
    expect(modelLine(model({ status: "waiting" }) as any)).toBe("Waiting for Wi-Fi");
    expect(modelLine(model({ status: "paused", percent: 10, bytes: 62_000_000 }) as any)).toBe("Paused at 10% · 62 MB of 620 MB");
    expect(modelLine(model({ status: "failed", problem: "space" }) as any)).toBe("Download stopped: not enough space");
    expect(modelLine(model({ status: "ready", percent: 100, bytes: size }) as any)).toBe("On this phone · 620 MB");
  });

  it("downloads on a tap, and follows the download's progress", async () => {
    const v = await render(<SettingsScreen />);
    await press(v, "Download");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith(false);
    await act(async () => emit("onDownload", model({ status: "downloading", percent: 7, bytes: 43_000_000 })));
    expect(v.getByLabelText("Speech model state").props.children).toBe("Downloading 7% · 43 MB of 620 MB");
    expect(v.getByLabelText("Cancel download")).toBeTruthy();
  });

  it("waiting for Wi-Fi offers mobile data", async () => {
    HarnsVoice.modelState.mockReturnValue(model({ status: "waiting" }));
    const v = await render(<SettingsScreen />);
    await press(v, "Use mobile data");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith(true);
  });

  it("a downloaded model shows its size and deletes after asking", async () => {
    HarnsVoice.modelState.mockReturnValue(model({ status: "ready", percent: 100, bytes: size }));
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech model state").props.children).toBe("On this phone · 620 MB");
    await press(v, "Delete");
    expect(ask).toHaveBeenCalled();
    expect(HarnsVoice.deleteModel).toHaveBeenCalled();
  });

  it("a download under way can be stopped, after asking", async () => {
    HarnsVoice.modelState.mockReturnValue(model({ status: "downloading", percent: 30, bytes: 186_000_000 }));
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Stop").onPress());
    const v = await render(<SettingsScreen />);
    await press(v, "Cancel download");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Stop the download?");
    expect(HarnsVoice.deleteModel).toHaveBeenCalled();
  });

  it("doesn't offer the voice benchmark, even with the model downloaded", async () => {
    HarnsVoice.modelState.mockReturnValue(model({ status: "ready", percent: 100, bytes: size }));
    const ready = await render(<SettingsScreen />);
    expect(ready.queryByLabelText("Voice benchmark")).toBeNull();
  });

  it("with voice input off, the engine can't change", async () => {
    useSettings.getState().update({ voiceInput: false });
    const v = await render(<SettingsScreen />);
    await press(v, "Speech to text Hex");
    expect(useSettings.getState().voiceEngine).toBe("phone");
  });
});

