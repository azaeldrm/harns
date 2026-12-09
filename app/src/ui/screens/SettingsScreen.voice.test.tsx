import { act, fireEvent, render } from "@testing-library/react-native";
import { useDictation, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { emit, heard, modelOf, readyModel, withReady } from "@/testing/harns-voice-mock";
import { SettingsScreen, modelLine } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));

beforeEach(() => useSettings.getState().update({ ...DEFAULT_SETTINGS }));
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings › Voice input", () => {
  const { HarnsVoice } = require("harns-voice");
  const { Alert } = require("react-native");
  const model = (o: object) => modelOf("whisper", o);
  const whisperIs = (o: object) => HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano") => modelOf(m, m === "whisper" ? o : {}));
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => HarnsVoice.modelState.mockImplementation(withReady()));

  it("send as soon as it's written: off by default, a tap turns it on", async () => {
    const v = await render(<SettingsScreen />);
    expect(useSettings.getState().voiceAfter).toBe("box");
    await press(v, "Send as soon as it's written");
    expect(useSettings.getState().voiceAfter).toBe("send");
  });

  it("says where the model is", () => {
    expect(modelLine(model({}) as any)).toBe("Not downloaded · 886 MB");
    expect(modelLine(model({ status: "downloading", percent: 42, bytes: 260_000_000 }) as any)).toBe("Downloading 42% · 260 MB of 886 MB");
    expect(modelLine(model({ status: "waiting" }) as any)).toBe("Waiting for Wi-Fi");
    expect(modelLine(model({ status: "paused", percent: 10, bytes: 62_000_000 }) as any)).toBe("Paused at 10% · 62 MB of 886 MB");
    expect(modelLine(model({ status: "failed", problem: "space" }) as any)).toBe("Download stopped: not enough space");
    expect(modelLine(readyModel("whisper") as any)).toBe("On this phone · 886 MB");
  });

  it("downloads on a tap, and follows the download's progress", async () => {
    const v = await render(<SettingsScreen />);
    await press(v, "Download Whisper");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisper", false);
    await act(async () => emit("onDownload", model({ status: "downloading", percent: 7, bytes: 43_000_000 })));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Downloading 7% · 43 MB of 886 MB");
    expect(v.getByLabelText("Cancel download Whisper")).toBeTruthy();
  });

  it("waiting for Wi-Fi offers mobile data", async () => {
    whisperIs({ status: "waiting" });
    const v = await render(<SettingsScreen />);
    await press(v, "Use mobile data Whisper");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisper", true);
  });

  it("a downloaded model shows its size and deletes after asking", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("On this phone · 886 MB");
    await press(v, "Delete Whisper");
    expect(ask).toHaveBeenCalled();
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisper");
  });

  it("a download under way can be stopped, after asking", async () => {
    whisperIs({ status: "downloading", percent: 30, bytes: 186_000_000 });
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Stop").onPress());
    const v = await render(<SettingsScreen />);
    await press(v, "Cancel download Whisper");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Stop downloading Whisper?");
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisper");
  });

  it("Whisper, Cohere nano or Hex: a tap chooses, and downloads nothing", async () => {
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    await press(v, "Speech to text Cohere nano");
    expect(useSettings.getState().voiceEngine).toBe("nano");
    await press(v, "Speech to text Hex");
    expect(useSettings.getState().voiceEngine).toBe("hex");
    expect(HarnsVoice.downloadModel).not.toHaveBeenCalled();
  });

  it("each model has its own download, progress and delete", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Cohere nano state").props.children).toBe("Not downloaded · 528 MB");
    await press(v, "Download Cohere nano");
    expect(HarnsVoice.downloadModel.mock.calls).toEqual([["nano", false]]);
    await act(async () => emit("onDownload", modelOf("nano", { status: "downloading", percent: 50, bytes: 264_000_000 })));
    expect(v.getByLabelText("Cohere nano state").props.children).toBe("Downloading 50% · 264 MB of 528 MB");
    expect(v.getByLabelText("Whisper state").props.children).toBe("On this phone · 886 MB");
    expect(v.getByLabelText("Delete Whisper")).toBeTruthy();
    jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Stop").onPress());
    await press(v, "Cancel download Cohere nano");
    expect(HarnsVoice.deleteModel.mock.calls).toEqual([["nano"]]);
  });

  it("shows how the last dictation went, once there was one", async () => {
    const v = await render(<SettingsScreen />);
    expect(v.queryByLabelText("Last dictation")).toBeNull();
    await act(async () => useDictation.getState().heard(heard("restart immich", "nano")));
    expect(v.getByLabelText("Last dictation").props.children).toBe("Last dictation: Cohere nano: 11 s of speech in 1.0 s");
  });

  it("doesn't offer the voice benchmark, even with the model downloaded", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const ready = await render(<SettingsScreen />);
    expect(ready.queryByLabelText("Voice benchmark")).toBeNull();
  });

  it("with voice input off, the engine can't change", async () => {
    useSettings.getState().update({ voiceInput: false });
    const v = await render(<SettingsScreen />);
    await press(v, "Speech to text Hex");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
  });
});

