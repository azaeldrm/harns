import { act, fireEvent, render } from "@testing-library/react-native";
import { useDictation, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { emit, heard, modelOf, needsModel, readyModel, withReady } from "@/testing/harns-voice-mock";
import { SettingsScreen, modelLine, npuPartLine, selectedEngineWarning } from "./SettingsScreen";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), router: { push: jest.fn() } }));
jest.mock("@/services/watch-permissions", () => ({ askWatchPermissions: jest.fn(async () => {}), watchPermissionsGranted: jest.fn(async () => true) }));

beforeEach(() => useSettings.getState().update({ ...DEFAULT_SETTINGS }));
const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));

describe("Settings › Voice input & Speech to text", () => {
  const { HarnsVoice } = require("harns-voice");
  const { Alert } = require("react-native");
  const model = (o: object) => modelOf("whisper", o);
  const whisperIs = (o: object) => HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano" | "whisperNpu") => modelOf(m, m === "whisper" ? o : {}));
  beforeEach(() => {
    jest.clearAllMocks();
    HarnsVoice.answerer.mockReturnValue("hex");
    HarnsVoice.npuSupported.mockReturnValue(false);
    HarnsVoice.modelState.mockImplementation(withReady());
    useDictation.setState({ last: null });
  });
  afterEach(() => {
    HarnsVoice.answerer.mockReturnValue("hex");
    HarnsVoice.npuSupported.mockReturnValue(false);
    HarnsVoice.modelState.mockImplementation(withReady());
  });

  it("send as soon as it's written: off by default, a tap turns it on", async () => {
    const v = await render(<SettingsScreen />);
    expect(useSettings.getState().voiceAfter).toBe("box");
    await press(v, "Send as soon as it's written");
    expect(useSettings.getState().voiceAfter).toBe("send");
  });

  it("formats every model state and NPU part state into one clear line", () => {
    expect(modelLine(model({}) as any)).toBe("Not downloaded · 886 MB");
    expect(modelLine(needsModel("whisperNpu", "whisper") as any)).toBe("Not downloaded · 886 MB");
    expect(modelLine(model({ status: "downloading", percent: 42, bytes: 260_000_000 }) as any)).toBe("Downloading 42% · 260 MB of 886 MB");
    expect(modelLine(model({ status: "waiting" }) as any)).toBe("Waiting for Wi-Fi");
    expect(modelLine(model({ status: "paused", percent: 10, bytes: 62_000_000 }) as any)).toBe("Paused at 10% · 62 MB of 886 MB");
    expect(modelLine(model({ status: "failed", problem: "space" }) as any)).toBe("Download stopped: not enough space");
    expect(modelLine(model({ status: "failed", problem: "connection" }) as any)).toBe("Download stopped: no connection");
    expect(modelLine(model({ status: "failed", problem: "server" }) as any)).toBe("Download stopped: the server failed");
    expect(modelLine(model({ status: "failed", problem: "unavailable" }) as any)).toBe("Unavailable");
    expect(modelLine(readyModel("whisper") as any)).toBe("Ready · 886 MB");
    // NPU part states when Whisper's file is already on disk
    expect(npuPartLine(modelOf("whisperNpu") as any)).toBeNull();
    expect(npuPartLine(readyModel("whisperNpu") as any)).toBeNull();
    expect(npuPartLine(modelOf("whisperNpu", { status: "downloading", percent: 42, bytes: 288_000_000 }) as any)).toBe("NPU part downloading 42% · 288 MB of 686 MB");
    expect(npuPartLine(modelOf("whisperNpu", { status: "waiting" }) as any)).toBe("NPU part waiting for Wi-Fi");
    expect(npuPartLine(modelOf("whisperNpu", { status: "paused", percent: 40, bytes: 274_000_000 }) as any)).toBe("NPU part paused at 40% · 274 MB of 686 MB");
    expect(npuPartLine(modelOf("whisperNpu", { status: "failed", problem: "connection" }) as any)).toBe("NPU part stopped: no connection");
    expect(npuPartLine(modelOf("whisperNpu", { status: "failed", problem: "unavailable" }) as any)).toBe("NPU part unavailable: Qualcomm moved or changed the file");
  });

  it("downloads on a tap, and follows the download's progress", async () => {
    useSettings.getState().update({ voiceEngine: "hex" });
    const v = await render(<SettingsScreen />);
    await press(v, "Download Whisper");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisper", false);
    await act(async () => emit("onDownload", model({ status: "downloading", percent: 7, bytes: 43_000_000 })));
    expect(v.getByLabelText("Whisper state").props.children).toBe("Downloading 7% · 43 MB of 886 MB");
    expect(v.getByLabelText("Cancel download Whisper")).toBeTruthy();
  });

  it("waiting for Wi-Fi offers mobile data", async () => {
    useSettings.getState().update({ voiceEngine: "hex" });
    whisperIs({ status: "waiting" });
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Waiting for Wi-Fi");
    await press(v, "Use mobile data Whisper");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisper", true);
  });

  it("each model row is just its name, with its state or download under it and no description line", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsScreen />);
    expect(v.queryByText(/listens for|fixes spelling|Fastest|Slower/)).toBeNull();
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
    expect(v.getByLabelText("Download Cohere nano")).toBeTruthy();
  });
  it("a downloaded model shows Ready · size and deletes after asking, switching away if it was selected", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper", "nano"));
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
    await press(v, "Delete Whisper");
    expect(ask).toHaveBeenCalled();
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisper");
    expect(useSettings.getState().voiceEngine).toBe("nano");
  });

  it("a download under way can be stopped, after asking", async () => {
    useSettings.getState().update({ voiceEngine: "hex" });
    whisperIs({ status: "downloading", percent: 30, bytes: 186_000_000 });
    const ask = jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Stop").onPress());
    const v = await render(<SettingsScreen />);
    await press(v, "Cancel download Whisper");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Stop downloading Whisper?");
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisper");
  });

  it("tapping a ready row or Hex selects it; tapping an unready row never selects it", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    expect(v.getByLabelText("Speech to text Cohere nano").props.accessibilityState.disabled).toBe(true);
    await press(v, "Speech to text Cohere nano");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
    await press(v, "Speech to text Hex");
    expect(useSettings.getState().voiceEngine).toBe("hex");
    expect(HarnsVoice.downloadModel).not.toHaveBeenCalled();
    await act(async () => emit("onDownload", readyModel("nano")));
    await press(v, "Speech to text Cohere nano");
    expect(useSettings.getState().voiceEngine).toBe("nano");
  });

  it("each model has its own download, progress and delete", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await render(<SettingsScreen />);
    await press(v, "Download Cohere nano");
    expect(HarnsVoice.downloadModel.mock.calls).toEqual([["nano", false]]);
    await act(async () => emit("onDownload", modelOf("nano", { status: "downloading", percent: 50, bytes: 264_000_000 })));
    expect(v.getByLabelText("Cohere nano state").props.children).toBe("Downloading 50% · 264 MB of 528 MB");
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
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

  it("with voice input off, the engine can't change and no warning banner shows", async () => {
    useSettings.getState().update({ voiceInput: false });
    const v = await render(<SettingsScreen />);
    expect(v.queryByLabelText("Speech to text warning")).toBeNull();
    await press(v, "Speech to text Hex");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
  });

  it("hides the GPU/NPU toggle on unsupported phones, and maps a stored whisperNpu choice to Whisper without losing it", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    const v = await render(<SettingsScreen />);
    expect(v.queryByLabelText("Whisper run mode")).toBeNull();
    expect(v.queryByLabelText("Whisper on NPU")).toBeNull();
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    expect(useSettings.getState().voiceEngine).toBe("whisperNpu");
  });

  it("merges Whisper GPU and NPU into one row on supported phones: saved whisperNpu selects NPU, toggling GPU/NPU works, and deleting Whisper removes both in one confirm", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    HarnsVoice.modelState.mockImplementation(withReady("whisper", "whisperNpu"));
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    const v = await render(<SettingsScreen />);
    expect(v.queryByLabelText("Whisper on NPU model")).toBeNull();
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    expect(v.getByLabelText("Whisper on NPU").props.accessibilityState.selected).toBe(true);
    expect(v.getByLabelText("Whisper on GPU").props.accessibilityState.selected).toBe(false);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 1.6 GB");
    // Switch to GPU
    await press(v, "Whisper on GPU");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
    expect(v.getByLabelText("Whisper on GPU").props.accessibilityState.selected).toBe(true);
    // Switch back to NPU
    await press(v, "Whisper on NPU");
    expect(useSettings.getState().voiceEngine).toBe("whisperNpu");
    // Single Delete confirm removes both Whisper and its NPU encoder, switching to Hex
    const ask = jest.spyOn(Alert, "alert").mockImplementationOnce((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    await press(v, "Delete Whisper");
    expect(ask.mock.calls.at(-1)?.[0]).toBe("Delete Whisper?");
    expect(ask.mock.calls.at(-1)?.[1]).toContain("Whisper and its NPU encoder");
    expect(HarnsVoice.deleteModel.mock.calls).toEqual([["whisperNpu"], ["whisper"]]);
    expect(useSettings.getState().voiceEngine).toBe("hex");
  });

  it("choosing NPU on top of installed Whisper downloads the 686 MB encoder while keeping GPU usable, and switches to NPU when ready", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    useSettings.getState().update({ voiceEngine: "whisper" });
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 886 MB");
    expect(v.getByLabelText("Whisper on GPU").props.accessibilityState.selected).toBe(true);
    // Tap NPU (faster) -> downloads NPU encoder on top of Whisper; GPU stays active meanwhile
    await press(v, "Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
    expect(useSettings.getState().voiceEngine).toBe("whisper");
    await act(async () => emit("onDownload", modelOf("whisperNpu", { status: "downloading", percent: 42, bytes: 288_000_000 })));
    expect(v.getByLabelText("Whisper NPU state").props.children).toBe("NPU part downloading 42% · 288 MB of 686 MB");
    expect(v.getByLabelText("Speech to text Whisper").props.accessibilityState.selected).toBe(true);
    // Once NPU finishes, automatically activates whisperNpu
    await act(async () => emit("onDownload", readyModel("whisperNpu")));
    expect(useSettings.getState().voiceEngine).toBe("whisperNpu");
    expect(v.getByLabelText("Whisper state").props.children).toBe("Ready · 1.6 GB");
  });

  it("shows honest paused/failed/unavailable NPU part states while Whisper GPU stays usable", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano" | "whisperNpu") =>
      m === "whisper" ? readyModel("whisper")
        : m === "whisperNpu" ? modelOf("whisperNpu", { status: "paused", percent: 40, bytes: 274_000_000 })
          : modelOf(m));
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text warning").props.children).toContain("NPU part is paused");
    expect(v.getByLabelText("Whisper NPU state").props.children).toBe("NPU part paused at 40% · 274 MB of 686 MB");
    await press(v, "Resume Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
    // Stopping NPU download keeps Whisper on GPU
    const ask = jest.spyOn(Alert, "alert").mockImplementationOnce((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Stop").onPress());
    await press(v, "Cancel download Whisper on NPU");
    expect(ask.mock.calls.at(-1)?.[1]).toContain("Whisper on GPU stays");
    expect(HarnsVoice.deleteModel).toHaveBeenCalledWith("whisperNpu");
    // Switching to GPU immediately makes Whisper runnable and clears the warning
    await press(v, "Whisper on GPU");
    expect(useSettings.getState().voiceEngine).toBe("whisper");
    expect(v.queryByLabelText("Speech to text warning")).toBeNull();
    // Unavailable NPU part shows plain message and Check again
    await act(async () => emit("onDownload", modelOf("whisperNpu", { status: "failed", problem: "unavailable" })));
    expect(v.getByLabelText("Whisper NPU state").props.children).toBe("NPU part unavailable: Qualcomm moved or changed the file");
    await press(v, "Check again Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
  });

  it("handles an upgraded phone where Whisper was deleted while the NPU encoder stayed on disk without fake paused %", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano" | "whisperNpu") =>
      m === "whisperNpu" ? needsModel("whisperNpu", "whisper") : modelOf(m));
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text warning").props.children).toContain("Whisper isn't downloaded yet");
    expect(v.getByLabelText("Whisper state").props.children).toBe("Can't run until downloaded");
    expect(v.getByLabelText("Whisper on NPU").props.accessibilityState.selected).toBe(true);
    expect(v.queryByText(/Needs Whisper's files/)).toBeNull();
    await press(v, "Download Whisper");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
  });

  it("warns when Hex is selected but not answering speech requests, and covers every warning message", async () => {
    HarnsVoice.answerer.mockReturnValue(null);
    useSettings.getState().update({ voiceEngine: "hex" });
    const v = await render(<SettingsScreen />);
    expect(v.getByLabelText("Speech to text warning").props.children).toContain("Hex isn't answering");
    expect(v.getByLabelText("Hex state").props.children).toBe("Hex app · not answering speech requests");
    expect(v.getByLabelText("Speech to text Hex").props.accessibilityState.disabled).toBe(true);
    const states = {
      whisper: modelOf("whisper", { status: "downloading", percent: 20, bytes: 100 }),
      nano: modelOf("nano", { status: "waiting" }),
      whisperNpu: modelOf("whisperNpu", { status: "failed", problem: "space" }),
    } as any;
    expect(selectedEngineWarning("whisper", states, true, true)).toContain("downloading");
    expect(selectedEngineWarning("nano", states, true, true)).toContain("waiting for Wi-Fi");
    expect(selectedEngineWarning("whisperNpu", states, true, true)).toContain("can't run");
    expect(selectedEngineWarning("whisper", { ...states, whisper: modelOf("whisper", { status: "paused", percent: 50, bytes: 100 }) }, true, true)).toContain("paused");
    const gpuReady = { ...states, whisper: readyModel("whisper") };
    expect(selectedEngineWarning("whisperNpu", { ...gpuReady, whisperNpu: modelOf("whisperNpu", { status: "downloading", percent: 40, bytes: 100 }) }, true, true)).toContain("NPU part is downloading");
    expect(selectedEngineWarning("whisperNpu", { ...gpuReady, whisperNpu: modelOf("whisperNpu", { status: "waiting" }) }, true, true)).toContain("NPU part is waiting");
    expect(selectedEngineWarning("whisperNpu", { ...gpuReady, whisperNpu: modelOf("whisperNpu", { status: "failed", problem: "connection" }) }, true, true)).toContain("NPU part couldn't download");
  });

  it("shows when a Whisper on NPU dictation fell back to GPU", async () => {
    const v = await render(<SettingsScreen />);
    await act(async () => useDictation.getState().heard({ text: "restart immich", model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true }));
    expect(v.getByLabelText("Last dictation").props.children).toBe("Last dictation: Whisper on NPU (fell back to GPU): 11 s of speech in 3.2 s");
  });

  it("groups Voice input toggles ahead of Speech to text unified list, Hex last, mobile data toggle, Last dictation and privacy footnote", async () => {
    await act(async () => useDictation.getState().heard(heard("restart immich", "nano")));
    const v = await render(<SettingsScreen />);
    const json = JSON.stringify(v.toJSON());
    const marks = [
      '"Voice input"',
      '"Mic in the chat"',
      `"Send as soon as it's written"`,
      '"Speech to text"',
      '"Whisper model"',
      '"Cohere nano model"',
      '"Hex model"',
      '"Download on mobile data"',
      '"Last dictation"',
      "They download on Wi-Fi unless mobile data is on.",
    ].map((s) => json.indexOf(s));
    expect(marks.every((i) => i >= 0)).toBe(true);
    for (let i = 1; i < marks.length; i++) expect(marks[i]).toBeGreaterThan(marks[i - 1]);
  });

  it("defaults Download on mobile data to off (with per-download action on waiting rows) and resumes waiting downloads when toggled on", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    HarnsVoice.modelState.mockImplementation((m: "whisper" | "nano" | "whisperNpu") => (
      m === "whisper" ? readyModel("whisper")
        : m === "whisperNpu" ? modelOf("whisperNpu", { status: "waiting" })
          : modelOf("nano", { status: "waiting" })
    ));
    const v = await render(<SettingsScreen />);
    const toggle = v.getByLabelText("Download on mobile data");
    expect(toggle.props.accessibilityState?.checked ?? toggle.props.value).toBe(false);
    expect(HarnsVoice.setMobileDataDownloads).toHaveBeenCalledWith(false);
    // While off, waiting rows still offer the per-download Mobile data action
    await press(v, "Use mobile data Whisper on NPU");
    expect(HarnsVoice.downloadModel).toHaveBeenLastCalledWith("whisperNpu", true);
    await press(v, "Use mobile data Cohere nano");
    expect(HarnsVoice.downloadModel).toHaveBeenLastCalledWith("nano", true);
    // Toggling Download on mobile data on persists and asks native to allow mobile data & resume waiting downloads
    await press(v, "Download on mobile data");
    expect(useSettings.getState().voiceMobileData).toBe(true);
    expect(HarnsVoice.setMobileDataDownloads).toHaveBeenLastCalledWith(true);
    // Downloads started while the toggle is on pass mobileData = true without asking
    await act(async () => emit("onDownload", modelOf("nano", { status: "absent" })));
    await press(v, "Download Cohere nano");
    expect(HarnsVoice.downloadModel).toHaveBeenLastCalledWith("nano", true);
  });
});
