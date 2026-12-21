import { fireEvent, render } from "@testing-library/react-native";
import { useAttachments } from "@/stores/attachments";
import { useMachines, useTerminals } from "@/stores";
import { heard, withReady } from "@/testing/harns-voice-mock";
import { AgentScreen } from "./AgentScreen";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({ machine: "m1", address: "t7" }) }));
// the drawer's gesture needs the native gesture root; its own tests cover where a drag settles
jest.mock("@/ui/tree/AgentDrawer", () => ({ AgentDrawer: ({ children }: any) => children }));
const mockConn = { call: jest.fn(async () => ({})) };
jest.mock("@/services/use-link", () => ({ useLink: () => mockConn }));
jest.mock("@/services/use-agent-session", () => ({
  useAgentSession: () => ({ term: { address: "t7", created_ms: 1, state: "live", status: { state: "idle" }, cwd: "/w", foreground: { argv: ["claude"] } }, program: "claude-code", key: "m1/t7@1", view: { messages: [], meta: {} }, readable: true }),
}));

describe("dictating in the chat", () => {
  const { HarnsVoice } = require("harns-voice");
  const { Linking, PermissionsAndroid } = require("react-native");
  const { useSettings } = require("@/stores");
  const { DEFAULT_SETTINGS } = require("@/stores/settings");
  beforeEach(() => {
    jest.clearAllMocks();
    useSettings.getState().update({ ...DEFAULT_SETTINGS });
    useMachines.setState({ machines: [{ id: "m1", name: "hilltop" } as any, { id: "m2", name: "hilltop-compute" } as any] } as any);
    useTerminals.setState({ byMachine: { m1: { terminals: { t9: { cwd: "/srv/hilltop/docker/immich" } } } } } as any);
    useAttachments.setState({ bySession: {}, paste: {} } as any);
    jest.spyOn(PermissionsAndroid, "check").mockResolvedValue(true);
    HarnsVoice.npuSupported.mockReturnValue(false);
    HarnsVoice.modelState.mockImplementation(withReady());
  });
  // a chat with an empty box (an earlier test's draft cleared), where the mic sits in send's place
  const open = async () => { const v = await render(<AgentScreen />); await fireEvent.changeText(v.getByLabelText("Message"), ""); return v; };
  const tap = async (v: any, label: string) => fireEvent.press(v.getByLabelText(label));

  it("the model not downloaded: the line offers the download and starts it on tap", async () => {
    const v = await open();
    await tap(v, "Dictate");
    expect(v.getByLabelText("Send error").props.children).toBe("The speech model isn't on this phone yet.");
    await tap(v, "Download (886 MB)");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisper", false);
    expect(v.getByLabelText("Send error").props.children).toMatch(/Settings › Speech to text/);
    expect(v.queryByLabelText("Download (886 MB)")).toBeNull();
  });

  it("no microphone permission: the line opens harns's settings", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    PermissionsAndroid.check.mockResolvedValueOnce(false);
    jest.spyOn(PermissionsAndroid, "request").mockResolvedValueOnce("never_ask_again");
    const settingsOpened = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const v = await open();
    await tap(v, "Dictate");
    expect(v.getByLabelText("Send error").props.children).toBe("harns may not use the microphone.");
    await tap(v, "Open settings");
    expect(settingsOpened).toHaveBeenCalled();
  });

  it("with the model there, the box records and Whisper gets the machines, folders and this agent's folder as hints", async () => {
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich on hilltop"));
    const v = await open();
    await tap(v, "Dictate");
    expect(HarnsVoice.start).toHaveBeenCalledWith("whisper", "immich, w, hilltop-compute, hilltop");
    await tap(v, "Done dictating");
    expect(HarnsVoice.stop).toHaveBeenCalledWith("immich, w, hilltop-compute, hilltop");
    expect(v.getByLabelText("Message").props.value).toBe("restart immich on hilltop");
  });

  it("send as soon as it's written: what was said goes to the agent, and the box is left empty", async () => {
    useSettings.getState().update({ voiceAfter: "send" });
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich"));
    const v = await open();
    await tap(v, "Dictate");
    await tap(v, "Done dictating");
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", expect.objectContaining({ terminal: "t7", text: expect.stringContaining("restart immich") }), expect.anything());
    expect(v.getByLabelText("Message").props.value).toBe("");
  });

  it("sent by itself while scrolled up: the conversation stays where it is", async () => {
    useSettings.getState().update({ voiceAfter: "send" });
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich"));
    const v = await open();
    await fireEvent.scroll(v.getByLabelText("Conversation"), { nativeEvent: { contentOffset: { x: 0, y: 600 }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 700 } } });
    await tap(v, "Dictate");
    await tap(v, "Done dictating");
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", expect.anything(), expect.anything());
    expect(v.getByLabelText("Conversation").props.maintainVisibleContentPosition).toBeTruthy();
  });

  it("voice input off: no mic", async () => {
    useSettings.getState().update({ voiceInput: false });
    const v = await open();
    expect(v.queryByLabelText("Dictate")).toBeNull();
  });

  it("Whisper on NPU chosen on a supported phone: offers its download when missing, and records with hints when ready", async () => {
    HarnsVoice.npuSupported.mockReturnValue(true);
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await open();
    await tap(v, "Dictate");
    expect(HarnsVoice.start).not.toHaveBeenCalled();
    await tap(v, "Download (686 MB)");
    expect(HarnsVoice.downloadModel).toHaveBeenCalledWith("whisperNpu", false);
    HarnsVoice.modelState.mockImplementation(withReady("whisper", "whisperNpu"));
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich on Hill Top", "whisperNpu"));
    await tap(v, "Dictate");
    expect(HarnsVoice.start).toHaveBeenCalledWith("whisperNpu", "immich, w, hilltop-compute, hilltop");
    await tap(v, "Done dictating");
    expect(HarnsVoice.stop).toHaveBeenCalledWith("immich, w, hilltop-compute, hilltop");
    expect(v.getByLabelText("Message").props.value).toBe("restart immich on Hill Top");
  });

  it("stored whisperNpu on an unsupported phone falls back to Whisper", async () => {
    HarnsVoice.npuSupported.mockReturnValue(false);
    useSettings.getState().update({ voiceEngine: "whisperNpu" });
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    const v = await open();
    await tap(v, "Dictate");
    expect(HarnsVoice.start).toHaveBeenCalledWith("whisper", "immich, w, hilltop-compute, hilltop");
  });

  it("on-phone dictation with send-as-soon sends the joined transcript and cancel discards it", async () => {
    useSettings.getState().update({ voiceEngine: "whisper", voiceAfter: "send" });
    HarnsVoice.modelState.mockImplementation(withReady("whisper"));
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich and check the logs", "whisper"));
    const v = await open();
    await tap(v, "Dictate");
    await tap(v, "Done dictating");
    expect(mockConn.call).toHaveBeenCalledWith("terminal.send", expect.objectContaining({ terminal: "t7", text: expect.stringContaining("restart immich and check the logs") }), expect.anything());
    expect(v.getByLabelText("Message").props.value).toBe("");

    // Cancel during on-phone recording calls native cancel and never inserts or sends anything
    mockConn.call.mockClear();
    await tap(v, "Dictate");
    await tap(v, "Cancel dictation");
    expect(HarnsVoice.cancel).toHaveBeenCalled();
    expect(mockConn.call).not.toHaveBeenCalled();
    expect(v.getByLabelText("Message").props.value).toBe("");
  });

  it("Cohere 2B on NPU works on supported NPU phones and falls back to Whisper on unsupported phones", async () => {
    HarnsVoice.npuSupported.mockReturnValue(false);
    useSettings.getState().update({ voiceEngine: "cohere2bNpu" });
    HarnsVoice.cohereHosted.mockReturnValue(true);
    HarnsVoice.modelState.mockImplementation(withReady("whisper", "cohere2bNpu"));
    const v = await open();
    await tap(v, "Dictate");
    expect(HarnsVoice.start).toHaveBeenCalledWith("whisper", expect.stringContaining("immich"));
    // supported NPU phone -> uses cohere2bNpu directly, passes hints at start, and fixes spelling from chat hints
    HarnsVoice.npuSupported.mockReturnValue(true);
    const v2 = await open();
    HarnsVoice.stop.mockResolvedValueOnce(heard("restart immich on Hill Top", "cohere2bNpu"));
    await tap(v2, "Dictate");
    expect(HarnsVoice.start).toHaveBeenLastCalledWith("cohere2bNpu", HarnsVoice.start.mock.calls[0][1]);
    await tap(v2, "Done dictating");
    expect(v2.getByLabelText("Message").props.value).toBe(`restart immich on ${useMachines.getState().machines[0].name}`);
  });
});

