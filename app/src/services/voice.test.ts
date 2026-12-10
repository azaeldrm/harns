import { HarnsVoice } from "harns-voice";
import { useDictation } from "@/stores";
import { emit, heard, modelOf, needsModel, readyModel, withReady } from "@/testing/harns-voice-mock";
import { HINT_BUDGET, VOICE_LINES, buildHints, canDictate, chooseEngine, dependentsUsing, dictate, dictationLine, effectiveEngine, engineCanRun, fallbackEngineAfterDelete, phoneRecording, recentTexts, sizeLabel, techWords, tokensIn, withSaid, insertSaid } from "./voice";

describe("voice", () => {
  it("offers the mic while a speech app answers, Hex or another", () => {
    (HarnsVoice.answerer as jest.Mock).mockReturnValueOnce("hex").mockReturnValueOnce("other").mockReturnValueOnce(null);
    expect([canDictate(), canDictate(), canDictate()]).toEqual([true, true, false]);
  });
  it("gives back what was said, trimmed; nothing when cancelled or silent", async () => {
    (HarnsVoice.listen as jest.Mock).mockResolvedValueOnce("  restart immich  ").mockResolvedValueOnce(null).mockResolvedValueOnce("   ");
    expect([await dictate(), await dictate(), await dictate()]).toEqual(["restart immich", null, null]);
  });
  it("no speech app: says how to turn Hex's on", async () => {
    (HarnsVoice.listen as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("none"), { code: "none" }));
    await expect(dictate()).rejects.toThrow(/Answer apps' speech requests/);
  });
  it("adds what was said to the box: alone when empty, after a space otherwise", () => {
    expect([withSaid("", "hi"), withSaid("check", "the disk"), withSaid("check ", "the disk")]).toEqual(["hi", "check the disk", "check the disk"]);
  });
  it("puts what was said at the cursor, spaced from the words around it", () => {
    expect(insertSaid("", "hi")).toEqual({ text: "hi", cursor: 2 });
    expect(insertSaid("check", "the disk")).toEqual({ text: "check the disk", cursor: 14 });
    expect(insertSaid("restart now", "immich", { start: 7, end: 7 })).toEqual({ text: "restart immich now", cursor: 14 });
    expect(insertSaid("restart now", "immich", { start: 8, end: 8 })).toEqual({ text: "restart immich now", cursor: 14 });
    expect(insertSaid("fix it.", "the reader", { start: 6, end: 6 })).toEqual({ text: "fix it the reader.", cursor: 17 });
    expect(insertSaid("restart X now", "immich", { start: 8, end: 9 })).toEqual({ text: "restart immich now", cursor: 14 });
    expect(insertSaid("go", "first", { start: 0, end: 0 })).toEqual({ text: "first go", cursor: 5 });
    expect(insertSaid("abc", "x", { start: 99, end: 120 })).toEqual({ text: "abc x", cursor: 5 });
  });
});

describe("which engine takes the mic", () => {
  const base = { enabled: true, prefer: "whisper" as const, ready: [], hex: true };
  it("the chosen model once it's on the phone, whatever else is", () => {
    expect(chooseEngine({ ...base, ready: ["whisper"] })).toBe("whisper");
    expect(chooseEngine({ ...base, ready: ["whisper", "nano"] })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "nano", ready: ["whisper", "nano"] })).toBe("nano");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper", "whisperNpu"] })).toBe("whisperNpu");
  });
  it("the chosen model missing: the other doesn't stand in for it", () => {
    expect(chooseEngine({ ...base, prefer: "nano", ready: ["whisper"] })).toBe("nano");
    expect(chooseEngine({ ...base, prefer: "nano", ready: ["whisper"], hexMeanwhile: true })).toBe("hex");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper"] })).toBe("whisperNpu");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper"], hexMeanwhile: true })).toBe("hex");
  });
  it("on a phone without NPU support, whisperNpu maps to Whisper and is never chosen", () => {
    expect(effectiveEngine("whisperNpu", false)).toBe("whisper");
    expect(effectiveEngine("whisperNpu", true)).toBe("whisperNpu");
    expect(effectiveEngine("nano", false)).toBe("nano");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper"], npu: false })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisperNpu"], npu: false })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "hex", hex: false, ready: ["whisperNpu"], npu: false })).toBeNull();
  });
  it("without the model, still that model (its tap offers the download) until Use Hex says otherwise", () => {
    expect(chooseEngine(base)).toBe("whisper");
    expect(chooseEngine({ ...base, hexMeanwhile: true })).toBe("hex");
    expect(chooseEngine({ ...base, hexMeanwhile: true, hex: false })).toBe("whisper");
  });
  it("Hex chosen: Hex while it answers, else a model that's on the phone, else no mic", () => {
    expect(chooseEngine({ ...base, prefer: "hex" })).toBe("hex");
    expect(chooseEngine({ ...base, prefer: "hex", hex: false, ready: ["nano"] })).toBe("nano");
    expect(chooseEngine({ ...base, prefer: "hex", hex: false })).toBeNull();
  });
  it("no mic with voice input off", () => {
    expect(chooseEngine({ ...base, enabled: false, ready: ["whisper"] })).toBeNull();
  });
  it("reports installed dependents of a shared model and whether an engine can run", () => {
    const bothReady = { whisper: readyModel("whisper"), nano: modelOf("nano"), whisperNpu: readyModel("whisperNpu") } as any;
    expect(dependentsUsing("whisper", bothReady)).toEqual(["whisperNpu"]);
    expect(dependentsUsing("whisper", bothReady, ["whisper", "nano"])).toEqual([]);
    expect(dependentsUsing("nano", bothReady)).toEqual([]);
    expect(engineCanRun("whisperNpu", bothReady, true, true)).toBe(true);
    expect(engineCanRun("whisperNpu", bothReady, true, false)).toBe(true); // maps to ready whisper
    const broken = { whisper: modelOf("whisper"), nano: modelOf("nano"), whisperNpu: needsModel("whisperNpu", "whisper") } as any;
    expect(dependentsUsing("whisper", broken)).toEqual(["whisperNpu"]);
    expect(engineCanRun("whisperNpu", broken, true, true)).toBe(false);
    expect(engineCanRun("hex", broken, true, true)).toBe(true);
    expect(engineCanRun("hex", broken, false, true)).toBe(false);
    expect(fallbackEngineAfterDelete(["whisper", "whisperNpu"], { ...bothReady, nano: readyModel("nano") }, ["whisper", "nano", "whisperNpu"], true)).toBe("nano");
    expect(fallbackEngineAfterDelete(["whisper", "whisperNpu"], bothReady, ["whisper", "nano", "whisperNpu"], true)).toBe("hex");
    expect(fallbackEngineAfterDelete(["whisper", "whisperNpu"], bothReady, ["whisper", "nano", "whisperNpu"], false)).toBeNull();
  });
});

describe("Whisper's hints", () => {
  it("counts tokens conservatively: never fewer than Whisper's tokenizer would", () => {
    // Whisper's tokenizer: "homelab" 2-3, "-" 1, "compute" 1-2; ours rounds every piece up
    expect(tokensIn("homelab-compute")).toBeGreaterThanOrEqual(5);
    expect(tokensIn("AgentScreen.tsx")).toBe(2 + 2 + 1 + 1);
    expect(tokensIn("v0.1.5")).toBe(6);
    expect(tokensIn("")).toBe(0);
  });
  it("picks file, command and code words from the conversation, not plain English", () => {
    const words = techWords(["Restart the immich container with docker compose up -d --build", "Edited app/src/ui/Composer.tsx and withSaid() in voice.ts", "Looks good to me"]);
    expect(words).toEqual(expect.arrayContaining(["Composer.tsx", "voice.ts", "--build"]));
    expect(words).not.toEqual(expect.arrayContaining(["Restart", "container", "Looks"]));
    // newest first
    expect(words.indexOf("voice.ts")).toBeLessThan(words.indexOf("--build"));
  });
  it("puts the machines last (most important), then the folder, names and the conversation's words before them", () => {
    const hints = buildHints({ machines: ["homelab", "homelab-compute"], names: ["immich", "murmur"], folder: "/srv/code/harns/", recent: ["see Composer.tsx"] });
    expect(hints).toBe("Composer.tsx, murmur, immich, harns, homelab-compute, homelab");
  });
  it("stays within Whisper's prompt budget, dropping the least important first", () => {
    const recent = [Array.from({ length: 300 }, (_, i) => `file${i}.tsx`).join(" ")];
    const hints = buildHints({ machines: ["homelab-compute"], folder: "~/code/harns", recent });
    expect(tokensIn(hints)).toBeLessThanOrEqual(HINT_BUDGET); // its commas counted too
    expect(hints.endsWith("harns, homelab-compute")).toBe(true);
    // the newest conversation words are kept over older ones
    expect(hints).toContain("file299.tsx");
    expect(hints).not.toContain("file0.tsx");
  });
  it("never lets control-token text through, and drops repeats", () => {
    expect(buildHints({ machines: ["<|endoftext|>", "homelab", "Homelab"] })).toBe("homelab, endoftext");
    expect(buildHints({})).toBe("");
  });
  it("reads the recent rows' text and the tools' targets", () => {
    expect(recentTexts([{ kind: "message", text: "hi" }, { kind: "tools", calls: [{ k: "shell", d: "npm test" }, { k: "read", d: "voice.ts" }] }])).toEqual(["hi", "npm test", "voice.ts"]);
  });
});

describe("recording in the box", () => {
  const { PermissionsAndroid } = require("react-native");
  let check: jest.SpyInstance, request: jest.SpyInstance;
  beforeEach(() => {
    check = jest.spyOn(PermissionsAndroid, "check").mockResolvedValue(true);
    request = jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
    jest.clearAllMocks();
    (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper"));
  });
  afterAll(() => (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady()));
  it("asks for the microphone the first time, then records", async () => {
    check.mockResolvedValueOnce(false);
    await phoneRecording(() => "whisper", () => "").start();
    expect(request).toHaveBeenCalled();
    expect(HarnsVoice.start).toHaveBeenCalled();
  });
  it("no microphone permission: says so, without recording", async () => {
    check.mockResolvedValueOnce(false); request.mockResolvedValueOnce("never_ask_again");
    await expect(phoneRecording(() => "whisper", () => "").start()).rejects.toMatchObject({ code: "permission", message: VOICE_LINES.permission });
    expect(HarnsVoice.start).not.toHaveBeenCalled();
  });
  it("the model not downloaded: its own line, before asking for the microphone", async () => {
    (HarnsVoice.modelState as jest.Mock).mockReturnValueOnce(modelOf("whisper", { status: "downloading", percent: 5, bytes: 1 }));
    check.mockResolvedValueOnce(false);
    await expect(phoneRecording(() => "whisper", () => "").start()).rejects.toMatchObject({ code: "noModel" });
    expect(request).not.toHaveBeenCalled();
    expect(HarnsVoice.start).not.toHaveBeenCalled();
    // and if it went meanwhile (deleted), the engine says so
    (HarnsVoice.start as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("x"), { code: "noModel" }));
    await expect(phoneRecording(() => "whisper", () => "").start()).rejects.toMatchObject({ code: "noModel" });
  });
  it("stop hands Whisper the hints as they are then, and gives back the words trimmed", async () => {
    let folder = "a";
    (HarnsVoice.stop as jest.Mock).mockResolvedValueOnce(heard("  restart immich "));
    const rec = phoneRecording(() => "whisper", () => folder);
    folder = "harns";
    expect(await rec.stop()).toBe("restart immich");
    expect(HarnsVoice.stop).toHaveBeenCalledWith("harns");
  });
  it("a change of model counts from the next dictation, and each asks only whether its own is there", async () => {
    let model: "whisper" | "nano" | "whisperNpu" = "whisper";
    const rec = phoneRecording(() => model, () => "");
    await rec.start();
    model = "nano";
    await expect(rec.start()).rejects.toMatchObject({ code: "noModel" }); // Whisper's on the phone, nano isn't
    model = "whisperNpu";
    await expect(rec.start()).rejects.toMatchObject({ code: "noModel" }); // Whisper's on the phone, whisperNpu isn't
    (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper", "nano", "whisperNpu"));
    model = "nano";
    await rec.start();
    model = "whisperNpu";
    await rec.start();
    expect((HarnsVoice.start as jest.Mock).mock.calls).toEqual([["whisper"], ["nano"], ["whisperNpu"]]);
  });
  it("the hints put nano's spelling right; Whisper and Whisper on NPU get the hints in their prompt and stay as they came", async () => {
    const rec = phoneRecording(() => "nano", () => "AgentScreen.tsx, --children, homelab");
    (HarnsVoice.stop as jest.Mock)
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Home Lab for the children.", "nano"))
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Home Lab."))
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Home Lab.", "whisperNpu"));
    expect(await rec.stop()).toBe("Open AgentScreen.tsx on homelab for the children.");
    expect(await rec.stop()).toBe("Open agent screen.tsx on Home Lab.");
    expect(await rec.stop()).toBe("Open agent screen.tsx on Home Lab.");
    expect((HarnsVoice.stop as jest.Mock).mock.calls[2]).toEqual(["AgentScreen.tsx, --children, homelab"]);
  });
  it("keeps the last dictation's model, times and fallback flag, never its words; one that heard nothing changes nothing", async () => {
    (HarnsVoice.stop as jest.Mock)
      .mockResolvedValueOnce(heard("restart immich", "nano"))
      .mockResolvedValueOnce(heard(""))
      .mockResolvedValueOnce(heard("restart immich", "whisperNpu", { fellBack: true }));
    const rec = phoneRecording(() => "nano", () => "");
    await rec.stop();
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent" });
    expect(useDictation.getState().last).toEqual({ model: "nano", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false });
    await rec.stop();
    expect(useDictation.getState().last).toEqual({ model: "whisperNpu", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: true });
  });
  it("says how the last dictation went, including a GPU fallback", () => {
    expect(dictationLine({ model: "nano", audioMs: 11_000, ms: 1_020, waitMs: 3 })).toBe("Cohere nano: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "whisper", audioMs: 2_960, ms: 3_080, waitMs: 2_240 })).toBe("Whisper: 3.0 s of speech in 3.1 s, after 2.2 s loading the model");
    expect(dictationLine({ model: "whisperNpu", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false })).toBe("Whisper on NPU: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true })).toBe("Whisper on NPU (fell back to GPU): 11 s of speech in 3.2 s");
    expect(dictationLine({ model: "whisperNpu", audioMs: 2_960, ms: 3_200, waitMs: 1_500, fellBack: true })).toBe("Whisper on NPU (fell back to GPU): 3.0 s of speech in 3.2 s, after 1.5 s loading the model");
  });
  it("nothing heard, or an empty transcript: Nothing heard; a failure: Transcription failed", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("x"), { code: "silent" })).mockResolvedValueOnce(heard(" ")).mockRejectedValueOnce(new Error("boom"));
    const rec = phoneRecording(() => "whisper", () => "");
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent", message: "Nothing heard." });
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent" });
    await expect(rec.stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (no code: boom). Try again." });
  });
  it("a failed transcription says why, from the engine's reason in brackets", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("Transcription failed (out of memory)"), { code: "failed" }))
      .mockRejectedValueOnce(Object.assign(new Error("Transcription failed (UnsatisfiedLinkError: dlopen failed)"), { code: "failed" }));
    const rec = phoneRecording(() => "whisper", () => "");
    await expect(rec.stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (out of memory). Try again." });
    await expect(rec.stop()).rejects.toMatchObject({ message: "Transcription failed (UnsatisfiedLinkError: dlopen failed). Try again." });
  });
  it("an unknown code says its code and message", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("Call rejected → Caused by: x"), { code: "ERR_UNEXPECTED" }));
    await expect(phoneRecording(() => "whisper", () => "").stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (ERR_UNEXPECTED: Call rejected → Caused by: x). Try again." });
  });
  it("cancelled meanwhile: null, no line", async () => {
    expect(await phoneRecording(() => "whisper", () => "").stop()).toBeNull();
  });
  it("passes the recorder's level on until unsubscribed", () => {
    const fn = jest.fn();
    const off = phoneRecording(() => "whisper", () => "").onLevel(fn);
    emit("onLevel", { level: 0.5, ms: 1200 });
    off();
    emit("onLevel", { level: 0.7, ms: 1250 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(0.5, 1200);
  });
  it("sizes read as MB or GB", () => {
    expect([sizeLabel(619_628_096), sizeLabel(1_625_935_488), sizeLabel(0)]).toEqual(["620 MB", "1.6 GB", "0 MB"]);
  });
});
