import { act, renderHook } from "@testing-library/react-native";
import { Linking, PermissionsAndroid } from "react-native";
import { RoarVoice, emit, heard, installRoarMock, modelOf, uninstallRoarMock, withReady } from "roar/testing";
import { useDictation, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { VOICE_LINES, downloadModel, openSettings, phoneRecording, useModelStates, useVoiceEngine } from "./voice";

describe("services/voice wiring", () => {
  let check: jest.SpyInstance;
  let request: jest.SpyInstance;

  beforeEach(() => {
    installRoarMock();
    jest.clearAllMocks();
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    useDictation.setState({ last: null });
    RoarVoice.npuSupported.mockReturnValue(false);
    RoarVoice.gpuSupported.mockReturnValue(true);
    RoarVoice.modelState.mockImplementation(withReady("whisper"));
    RoarVoice.start.mockResolvedValue(undefined);
    RoarVoice.stop.mockResolvedValue(null);
    check = jest.spyOn(PermissionsAndroid, "check").mockResolvedValue(true);
    request = jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  });

  afterEach(() => {
    uninstallRoarMock();
    jest.restoreAllMocks();
  });

  it("works cleanly without a native module", async () => {
    uninstallRoarMock();
    expect(() => downloadModel("whisper")).not.toThrow();
    const { result: states } = await renderHook(() => useModelStates());
    expect(states.current).toBeNull();
    const { result: engine } = await renderHook(() => useVoiceEngine({ voiceInput: true, voiceEngine: "whisper" }));
    expect(engine.current).toBeNull();
    const off = phoneRecording(() => "whisper", () => "").onLevel(jest.fn());
    expect(() => off()).not.toThrow();
  });

  it("uses harns' custom permission and model-load error lines", async () => {
    expect(VOICE_LINES.permission).toBe("harns may not use the microphone.");
    expect(VOICE_LINES.load).toBe("The speech model couldn't load. Delete it in Settings › Speech to text and download it again.");

    check.mockResolvedValueOnce(false);
    request.mockResolvedValueOnce("never_ask_again");
    await expect(phoneRecording(() => "whisper", () => "").start()).rejects.toMatchObject({
      code: "permission",
      message: "harns may not use the microphone.",
    });
    expect(RoarVoice.start).not.toHaveBeenCalled();

    RoarVoice.start.mockRejectedValueOnce(Object.assign(new Error("bad model"), { code: "load" }));
    await expect(phoneRecording(() => "whisper", () => "").start()).rejects.toMatchObject({
      code: "load",
      message: "The speech model couldn't load. Delete it in Settings › Speech to text and download it again.",
    });
  });

  it("records into useDictation via onHeard without keeping spoken text, and ignores silent dictations", async () => {
    RoarVoice.stop
      .mockResolvedValueOnce(heard("restart ripple", "whisper"))
      .mockResolvedValueOnce(heard("  "))
      .mockResolvedValueOnce(heard("restart ripple", "cohere2b", { fellBack: true, processor: "CPU" }));
    const rec = phoneRecording(() => "whisper", () => "");
    expect(await rec.stop()).toBe("restart ripple");
    expect(useDictation.getState().last).toEqual({
      model: "whisper",
      audioMs: 11_000,
      ms: 1_020,
      waitMs: 0,
      fellBack: false,
      processor: "GPU",
    });
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent", message: "Nothing heard." });
    expect(useDictation.getState().last?.model).toBe("whisper");
    expect(await rec.stop()).toBe("restart ripple");
    expect(useDictation.getState().last).toEqual({
      model: "cohere2b",
      audioMs: 11_000,
      ms: 1_020,
      waitMs: 0,
      fellBack: true,
      processor: "CPU",
    });
  });

  it("forwards model, hints, spelling repair, cancellation, and level events", async () => {
    let model: "whisper" | "nano" = "whisper";
    let hints = "hilltop";
    const rec = phoneRecording(() => model, () => hints);
    await rec.start();
    expect(RoarVoice.start).toHaveBeenCalledWith("whisper", "hilltop");

    hints = "AgentScreen.tsx, hilltop";
    RoarVoice.stop.mockResolvedValueOnce(heard("Open agent screen.tsx on Hill Top.", "nano"));
    expect(await rec.stop()).toBe("Open AgentScreen.tsx on hilltop.");
    expect(RoarVoice.stop).toHaveBeenCalledWith("AgentScreen.tsx, hilltop");

    model = "nano";
    await expect(rec.start()).rejects.toMatchObject({ code: "noModel" });
    RoarVoice.modelState.mockImplementation(withReady("whisper", "nano"));
    await rec.start();
    expect(RoarVoice.start).toHaveBeenLastCalledWith("nano", "AgentScreen.tsx, hilltop");

    expect(await rec.stop()).toBeNull();

    const fn = jest.fn();
    const off = rec.onLevel(fn);
    emit("onLevel", { level: 0.5, ms: 1200 });
    off();
    emit("onLevel", { level: 0.7, ms: 1250 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(0.5, 1200);
  });

  it("applies the mobile-data setting to downloadModel, useModelStates, and useVoiceEngine", async () => {
    downloadModel("whisper");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", false);
    downloadModel("whisper", true);
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("whisper", true);

    useSettings.getState().update({ voiceMobileData: true });
    downloadModel("nano");
    expect(RoarVoice.downloadModel).toHaveBeenLastCalledWith("nano", true);

    const { result } = await renderHook(() => useModelStates());
    expect(RoarVoice.setMobileDataDownloads).toHaveBeenLastCalledWith(true);
    await act(async () => {
      emit("onDownload", modelOf("nano", { status: "downloading", percent: 25, bytes: 100_000_000 }));
    });
    expect(result.current?.nano.status).toBe("downloading");

    await act(async () => {
      useSettings.getState().update({ voiceMobileData: false });
    });
    expect(RoarVoice.setMobileDataDownloads).toHaveBeenLastCalledWith(false);

    const { result: offEngine } = await renderHook(() => useVoiceEngine({ voiceInput: false, voiceEngine: "whisper", voiceMobileData: true }));
    expect(offEngine.current).toBeNull();
    expect(RoarVoice.setMobileDataDownloads).toHaveBeenLastCalledWith(true);

    const { result: mapped } = await renderHook(() => useVoiceEngine({ voiceInput: true, voiceEngine: "cohere2b" }));
    expect(mapped.current).toBe("whisper");
  });

  it("opens app settings through background()", async () => {
    const spy = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    openSettings();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
