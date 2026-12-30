import { act, fireEvent, render, within } from "@testing-library/react-native";
import { Alert } from "react-native";
import { RoarVoice, emit, heard, installRoarMock, modelOf, readyModel, uninstallRoarMock, withReady } from "roar/testing";
import { useDictation, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { SettingsSectionScreen, selectedEngineWarning } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));

const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings › Voice input & Speech to text", () => {
  const whisperIs = (o: object) => RoarVoice.modelState.mockImplementation((m) => modelOf(m, m === "whisper" ? o : {}));

  beforeEach(() => {
    installRoarMock();
    jest.clearAllMocks();
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    RoarVoice.npuSupported.mockReturnValue(false);
    RoarVoice.gpuSupported.mockReturnValue(true);
    RoarVoice.modelState.mockImplementation(withReady());
    useDictation.setState({ last: null });
  });

  afterEach(() => {
    uninstallRoarMock();
    jest.restoreAllMocks();
  });

  it("send as soon as it's written: off by default, a tap turns it on", async () => {
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(useSettings.getState().voiceAfter).toBe("box");
    await press(v, "Send as soon as it's written");
    expect(useSettings.getState().voiceAfter).toBe("send");
  });

  it("downloads on a tap, follows progress, and selects the model once ready", async () => {
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    await press(v, "Download Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenCalledWith("whisper", false);
    await act(async () => emit("onDownload", modelOf("whisper", { status: "downloading", percent: 7, bytes: 43_000_000 })));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Can't run · Downloading 7% · 43 MB of 886 MB");
    expect(v.getByLabelText("Cancel download Whisper")).toBeTruthy();

    await act(async () => emit("onDownload", readyModel("whisper")));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
  });

  it("waiting for Wi-Fi offers mobile data", async () => {
    whisperIs({ status: "waiting" });
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Can't run · Waiting for Wi-Fi");
    await press(v, "Use mobile data Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenCalledWith("whisper", true);
  });

  it("paused and failed states offer Resume and Try again", async () => {
    whisperIs({ status: "paused", percent: 42, bytes: 372_000_000 });
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Can't run · Paused at 42% · 372 MB of 886 MB");
    await press(v, "Resume Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", false);

    await act(async () => emit("onDownload", modelOf("whisper", { status: "failed", problem: "connection" })));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Can't run · Download stopped: no connection");
    await press(v, "Try again Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", false);
  });

  it("a downloaded model shows Ready · size, deletes after asking, and falls back to another ready model", async () => {
    RoarVoice.modelState.mockImplementation(withReady("whisper", "nano"));
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === "Delete")?.onPress?.());
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
    await press(v, "Delete Whisper");
    expect(ask).toHaveBeenCalled();
    expect(RoarVoice.deleteModel).toHaveBeenCalledWith("whisper");
    await act(async () => {});
    expect(useSettings.getState().voiceEngine).toBe("nano");
  });

  it("a download under way can be stopped, after asking", async () => {
    whisperIs({ status: "downloading", percent: 30, bytes: 186_000_000 });
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === "Stop")?.onPress?.());
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    await press(v, "Cancel download Whisper");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Stop downloading Whisper?");
    expect(RoarVoice.deleteModel).toHaveBeenCalledWith("whisper");
  });

  it("shows Whisper, Whisper Small, and Cohere Nano in order on non-NPU phones with plain run-mode labels", async () => {
    RoarVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.getByText("Whisper Large v3 Turbo")).toBeTruthy();
    expect(v.getByLabelText("Whisper on GPU").props.accessibilityRole).toBeUndefined();
    expect(v.queryByLabelText("Whisper on NPU")).toBeNull();
    expect(v.queryByLabelText("Cohere 2B model")).toBeNull();
    expect(v.getByLabelText("Whisper Small on CPU")).toBeTruthy();
    expect(v.getByLabelText("Cohere Nano on CPU")).toBeTruthy();

    const json = JSON.stringify(v.toJSON());
    const order = ["Whisper model", "Whisper Small model", "Cohere Nano model"].map((s) => json.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("shows CPU for Whisper when GPU isn't supported, and downloads/selects Whisper Small and Cohere Nano", async () => {
    RoarVoice.gpuSupported.mockReturnValue(false);
    RoarVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.getByLabelText("Whisper on CPU")).toBeTruthy();
    expect(v.queryByLabelText("Whisper on GPU")).toBeNull();

    await press(v, "Download Whisper Small");
    expect(RoarVoice.downloadModel).toHaveBeenCalledWith("whisperSmall", false);
    await act(async () => emit("onDownload", readyModel("whisperSmall")));
    expect(useSettings.getState().voiceEngine).toBe("whisperSmall");
    expect(v.getByLabelText("Whisper Small state").props.children).toBe("Ready · 270 MB");

    await press(v, "Download Cohere Nano");
    expect(RoarVoice.downloadModel).toHaveBeenCalledWith("nano", false);
    await act(async () => emit("onDownload", readyModel("nano")));
    expect(useSettings.getState().voiceEngine).toBe("nano");
    expect(v.getByLabelText("Cohere Nano state").props.children).toBe("Ready · 528 MB");
  });

  it("shows Cohere 2B second on NPU phones with NPU labels for Whisper, Cohere 2B, and Cohere Nano, and CPU for Whisper Small", async () => {
    RoarVoice.npuSupported.mockReturnValue(true);
    RoarVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    const group = v.getByLabelText("Speech to text");
    expect(within(group).getByText("Whisper Large v3 Turbo")).toBeTruthy();
    expect(within(group).getByText("Cohere Transcribe 2.0")).toBeTruthy();
    expect(v.getByLabelText("Whisper on NPU")).toBeTruthy();
    expect(v.getByLabelText("Cohere 2B on NPU")).toBeTruthy();
    expect(v.getByLabelText("Whisper Small on CPU")).toBeTruthy();
    expect(v.getByLabelText("Cohere Nano on NPU")).toBeTruthy();

    const json = JSON.stringify(v.toJSON());
    const order = ["Whisper model", "Cohere 2B model", "Whisper Small model", "Cohere Nano model"].map((s) => json.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));

    // Not ready yet: tapping radio does not select it
    await press(v, "Speech to text Cohere 2B");
    expect(useSettings.getState().voiceEngine).toBe("whisper");

    await press(v, "Download Cohere 2B");
    expect(RoarVoice.downloadModel).toHaveBeenCalledWith("cohere2b", false);
    await act(async () => emit("onDownload", modelOf("cohere2b", { status: "downloading", percent: 12, bytes: 280_000_000 })));
    expect(v.getByLabelText("Cohere 2B state").props.children).toBe("Downloading 12% · 280 MB of 2.4 GB");
    await act(async () => emit("onDownload", readyModel("cohere2b")));
    expect(useSettings.getState().voiceEngine).toBe("cohere2b");
    expect(v.getByLabelText("Cohere 2B state").props.children).toBe("Ready · 2.4 GB");
  });

  it("hides Cohere 2B on unsupported phones and maps a stored cohere2b choice to Whisper without overwriting it", async () => {
    RoarVoice.npuSupported.mockReturnValue(false);
    RoarVoice.modelState.mockImplementation(withReady("whisper"));
    useSettings.getState().update({ voiceEngine: "cohere2b" });
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.queryByLabelText("Speech to text Cohere 2B")).toBeNull();
    expect(v.queryByLabelText("Cohere 2B model")).toBeNull();
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    expect(useSettings.getState().voiceEngine).toBe("cohere2b");
  });

  it("with voice input off, the engine can't change and no warning banner shows", async () => {
    RoarVoice.modelState.mockImplementation(withReady("nano"));
    useSettings.getState().update({ voiceInput: false, voiceEngine: "whisper" });
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.queryByLabelText("Speech to text warning")).toBeNull();
    await press(v, "Speech to text Cohere Nano");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
  });

  it("covers every selected-engine warning message", () => {
    const base = {
      whisper: modelOf("whisper"),
      whisperSmall: modelOf("whisperSmall"),
      nano: modelOf("nano"),
      cohere2b: modelOf("cohere2b"),
    };
    expect(selectedEngineWarning("whisper", { ...base, whisper: readyModel("whisper") }, false)).toBeNull();
    expect(selectedEngineWarning("whisper", base, false)).toContain("Download it below");
    expect(selectedEngineWarning("whisper", { ...base, whisper: modelOf("whisper", { status: "downloading", percent: 20, bytes: 100 }) }, false)).toContain("downloading");
    expect(selectedEngineWarning("whisper", { ...base, whisper: modelOf("whisper", { status: "waiting" }) }, false)).toContain("waiting for Wi-Fi");
    expect(selectedEngineWarning("whisper", { ...base, whisper: modelOf("whisper", { status: "paused", percent: 50, bytes: 100 }) }, false)).toContain("paused");
    expect(selectedEngineWarning("cohere2b", { ...base, cohere2b: modelOf("cohere2b", { status: "failed", problem: "space" }) }, true)).toContain("can't run");
  });

  it("shows how the last dictation went, including NPU fallback", async () => {
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    expect(v.queryByLabelText("Last dictation")).toBeNull();
    await act(async () => useDictation.getState().heard(heard("restart ripple", "whisper")));
    expect(v.getByLabelText("Last dictation").props.children).toBe("Last dictation: Whisper on GPU: 11 s of speech in 1.0 s");
    await act(async () => useDictation.getState().heard(heard("restart ripple", "cohere2b", { fellBack: true, processor: "CPU" })));
    expect(v.getByLabelText("Last dictation").props.children).toBe("Last dictation: Cohere 2B (NPU fell back) on CPU: 11 s of speech in 1.0 s");
  });

  it("groups Microphone toggles ahead of Speech to text list, mobile data toggle, Last dictation and privacy footnote", async () => {
    await act(async () => useDictation.getState().heard(heard("restart ripple", "whisper")));
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    const json = JSON.stringify(v.toJSON());
    const marks = [
      '"Voice input"',
      '"Microphone"',
      '"Mic in the chat"',
      `"Send as soon as it's written"`,
      '"Speech to text"',
      '"Whisper model"',
      '"Download on mobile data"',
      '"Last dictation"',
      "What you say stays on this phone.",
    ].map((s) => json.indexOf(s));
    expect(marks.every((i) => i >= 0)).toBe(true);
    for (let i = 1; i < marks.length; i++) expect(marks[i]).toBeGreaterThan(marks[i - 1]);
  });

  it("defaults Download on mobile data to off and resumes waiting downloads when toggled on", async () => {
    RoarVoice.modelState.mockImplementation((m) =>
      m === "whisper" ? modelOf("whisper", { status: "waiting" }) : modelOf(m));
    const v = await render(<SettingsSectionScreen section="voice-input" />);
    const toggle = v.getByLabelText("Download on mobile data");
    expect(toggle.props.accessibilityState?.checked ?? toggle.props.value).toBe(false);
    expect(RoarVoice.setMobileDataDownloads).toHaveBeenCalledWith(false);

    await press(v, "Use mobile data Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", true);

    await press(v, "Download on mobile data");
    expect(useSettings.getState().voiceMobileData).toBe(true);
    expect(RoarVoice.setMobileDataDownloads).toHaveBeenLastCalledWith(true);

    await act(async () => emit("onDownload", modelOf("whisper", { status: "absent" })));
    await press(v, "Download Whisper");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", true);
  });
});
