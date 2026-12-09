import { act, fireEvent, render } from "@testing-library/react-native";
import { useDictation, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { SIZES, emit, heard, modelOf, readyModel, withReady } from "@/testing/harns-voice-mock";
import { SettingsScreen, modelLine } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));

beforeEach(() => useSettings.getState().update({ ...DEFAULT_SETTINGS }));
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings › Voice input", () => {
  const { HarnsVoice } = require("harns-voice");
  const { Alert } = require("react-native");
  const model = (o: object) => modelOf("whisper", o);
  const whisperIs = (o: object) => HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano" | "whisperNpu") => modelOf(m, m === "whisper" ? o : {}));
  beforeEach(() => {
    jest.clearAllMocks();
    HarnsVoice.npuSupported.mockReturnValue(false);
    useDictation.setState({ last: null });
  });
  afterEach(() => {
    HarnsVoice.npuSupported.mockReturnValue(false);
    HarnsVoice.modelState.mockImplementation(withReady());
  });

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

  it("hides Whisper on NPU on unsupported phones, and maps a stored whisperNpu choice to Whisper without losing it", async () => {
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    const v = await render(<SettingsScreen />);
    expect(v.queryByLabelText("Speech to text Whisper on NPU")).toBeNull();
    expect(v.queryByLabelText("Whisper on NPU model")).toBeNull();
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    expect(useSettings.getState().voiceEngine).toBe("whisperNpu");
  });

  it("shows Whisper on NPU on supported phones, chooses it without downloading, and shows all download states and delete", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    const total = SIZES.whisper + SIZES.whisperNpu;
    // absent, with Whisper not on the phone: size includes Whisper
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    await press(v, "Speech to text Whisper on NPU");
    expect(useSettings.getState().voiceEngine).toBe("whisperNpu");
    expect(HarnsVoice.downloadModel).not.toHaveBeenCalled();
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("Not downloaded · 1.6 GB (includes Whisper)");
    // downloading on a tap, following progress
    await press(v, "Download Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
    await act(async () => emit("onDownload", modelOf("whisperNpu", { status: "downloading", percent: 42, bytes: 660_000_000, size: total })));
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("Downloading 42% · 660 MB of 1.6 GB (includes Whisper)");
    expect(v.getByLabelText("Cancel download Whisper on NPU")).toBeTruthy();
    // paused (partly downloaded)
    await act(async () => emit("onDownload", modelOf("whisperNpu", { status: "paused", percent: 10, bytes: 157_000_000, size: total })));
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("Paused at 10% · 157 MB of 1.6 GB (includes Whisper)");
    expect(v.getByLabelText("Resume Whisper on NPU")).toBeTruthy();
    // Whisper finishes: whisperNpu's absent size drops to the encoder alone
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    await act(async () => emit("onDownload", readyModel("whisper")));
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("Not downloaded · 686 MB");
    // ready, then deleted after asking
    await act(async () => emit("onDownload", readyModel("whisperNpu")));
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("On this phone · 686 MB");
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    await press(v, "Delete Whisper on NPU");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Delete Whisper on NPU?");
    expect(ask.mock.calls.at(-1)?.[1]).toContain("Whisper stays");
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisperNpu");
  });

  it("says plainly when Whisper on NPU's download is unavailable, without promising a retry will work", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    const v = await render(<SettingsScreen />);
    await act(async () => emit("onDownload", modelOf("whisperNpu", { status: "failed", problem: "unavailable" })));
    expect(v.getByLabelText("Whisper on NPU state").props.children).toBe("Download not available: Qualcomm moved or changed the file");
    expect(v.queryByLabelText("Try again Whisper on NPU")).toBeNull();
    await press(v, "Check again Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
    // other models keep their usual failed line and Try again button
    await act(async () => emit("onDownload", modelOf("whisper", { status: "failed", problem: "server" })));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Download stopped: the server failed");
    expect(v.getByLabelText("Try again Whisper")).toBeTruthy();
  });

  it("shows when a Whisper on NPU dictation fell back to GPU", async () => {
    const v = await render(<SettingsScreen />);
    await act(async () => useDictation.getState().heard({ text: "restart immich", model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true }));
    expect(v.getByLabelText("Last dictation").props.children).toBe("Last dictation: Whisper on NPU (fell back to GPU): 11 s of speech in 3.2 s");
  });
});

