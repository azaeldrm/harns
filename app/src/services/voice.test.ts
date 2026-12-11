import { HarnsVoice } from "harns-voice";
import { memoryBacking } from "@/storage/backing";
import { useDictation } from "@/stores";
import { createSettingsStore } from "@/stores/settings";
import { emit, heard, modelOf, needsModel, readyModel, withReady } from "@/testing/harns-voice-mock";
import { HINT_BUDGET, VOICE_LINES, buildHints, chooseEngine, dependentsUsing, dictationLine, effectiveEngine, engineCanRun, fallbackEngineAfterDelete, insertSaid, migrateVoiceEngine, offeredModels, phoneRecording, recentTexts, sizeLabel, techWords, tokensIn, upgradedVoiceEngine } from "./voice";

describe("voice", () => {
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
  const base = { enabled: true, prefer: "whisper" as const, ready: [] };
  it("the chosen model once it's on the phone, or still that model so its tap offers the download", () => {
    expect(chooseEngine(base)).toBe("whisper");
    expect(chooseEngine({ ...base, ready: ["whisper"] })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper", "whisperNpu"] })).toBe("whisperNpu");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper"] })).toBe("whisperNpu");
  });
  it("on a phone without NPU support, whisperNpu maps to Whisper and is never chosen", () => {
    expect(effectiveEngine("whisperNpu", false)).toBe("whisper");
    expect(effectiveEngine("whisperNpu", true)).toBe("whisperNpu");
    expect(effectiveEngine("whisper", false)).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisper"], npu: false })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "whisperNpu", ready: ["whisperNpu"], npu: false })).toBe("whisper");
  });
  it("Whisper Small and Cohere Nano are direct CPU engines on every phone", () => {
    expect(chooseEngine({ ...base, prefer: "whisperSmall", ready: ["whisperSmall"], npu: true })).toBe("whisperSmall");
    expect(chooseEngine({ ...base, prefer: "nano", ready: ["nano"], npu: false })).toBe("nano");
    expect(chooseEngine({ ...base, prefer: "nano", ready: ["whisper"] })).toBe("nano");
    expect(effectiveEngine("nano", true)).toBe("nano");
    expect(effectiveEngine("whisperSmall", false)).toBe("whisperSmall");
    expect(engineCanRun("nano", { nano: readyModel("nano") } as any)).toBe(true);
    expect(engineCanRun("whisperSmall", { whisperSmall: modelOf("whisperSmall") } as any)).toBe(false);
  });
  it("cohere2bNpu requires NPU support like whisperNpu, mapping to Whisper otherwise", () => {
    jest.mocked(require("harns-voice").HarnsVoice.cohereHosted).mockReturnValue(true);
    expect(effectiveEngine("cohere2bNpu", false)).toBe("whisper");
    expect(effectiveEngine("cohere2bNpu", true)).toBe("cohere2bNpu");
    expect(chooseEngine({ ...base, prefer: "cohere2bNpu", ready: ["cohere2bNpu"], npu: false })).toBe("whisper");
    expect(chooseEngine({ ...base, prefer: "cohere2bNpu", ready: ["cohere2bNpu"], npu: true })).toBe("cohere2bNpu");
    expect(chooseEngine({ ...base, prefer: "cohere2bNpu", ready: ["whisper"], npu: true })).toBe("cohere2bNpu");
  });

  it("without a model host cohere2bNpu isn't offered and Cohere Nano still is; a stored choice of 2B means Whisper", () => {
    jest.mocked(require("harns-voice").HarnsVoice.cohereHosted).mockReturnValue(false);
    expect(offeredModels(true)).toEqual(["whisper", "whisperNpu", "whisperSmall", "nano"]);
    expect(offeredModels(true, true)).toEqual(["whisper", "whisperNpu", "whisperSmall", "nano", "cohere2bNpu"]);
    expect(offeredModels(false, true)).toEqual(["whisper", "whisperSmall", "nano"]);
    expect(effectiveEngine("nano", true)).toBe("nano");
    // Whisper even when only a CPU model is downloaded: the tap says it's missing and offers it, as for whisperNpu
    expect(chooseEngine({ enabled: true, prefer: "cohere2bNpu", ready: ["cohere2bNpu", "nano"], npu: true })).toBe("whisper");
  });
  it("no mic with voice input off", () => {
    expect(chooseEngine({ ...base, enabled: false, ready: ["whisper"] })).toBeNull();
  });
  it("reports installed dependents of a shared model and whether an engine can run", () => {
    const bothReady = { whisper: readyModel("whisper"), whisperNpu: readyModel("whisperNpu") } as any;
    expect(dependentsUsing("whisper", bothReady)).toEqual(["whisperNpu"]);
    expect(dependentsUsing("whisper", bothReady, ["whisper"])).toEqual([]);
    expect(dependentsUsing("whisperNpu", bothReady)).toEqual([]);
    expect(engineCanRun("whisperNpu", bothReady, true)).toBe(true);
    expect(engineCanRun("whisperNpu", bothReady, false)).toBe(true); // maps to ready whisper
    const broken = { whisper: modelOf("whisper"), whisperNpu: needsModel("whisperNpu", "whisper") } as any;
    expect(dependentsUsing("whisper", broken)).toEqual(["whisperNpu"]);
    expect(engineCanRun("whisperNpu", broken, true)).toBe(false);
    expect(fallbackEngineAfterDelete(["whisperNpu"], bothReady, ["whisper", "whisperNpu"])).toBe("whisper");
    expect(fallbackEngineAfterDelete(["whisper", "whisperNpu"], bothReady, ["whisper", "whisperNpu"])).toBeNull();
  });
  it("upgrades the removed engine hex to whisperNpu when NPU is supported and downloaded, otherwise whisper (GPU); nano stays nano", () => {
    const prevNpu = (HarnsVoice.npuSupported as jest.Mock).getMockImplementation();
    const prevState = (HarnsVoice.modelState as jest.Mock).getMockImplementation();
    try {
      // NPU supported + whisperNpu ready -> whisperNpu
      (HarnsVoice.npuSupported as jest.Mock).mockReturnValue(true);
      (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper", "whisperNpu"));
      expect(upgradedVoiceEngine()).toBe("whisperNpu");
      for (const old of ["hex"]) {
        const b = memoryBacking();
        b.set("settings", JSON.stringify({ voiceEngine: old }));
        const store = createSettingsStore(b);
        migrateVoiceEngine(store);
        expect(store.getState().voiceEngine).toBe("whisperNpu");
        expect(createSettingsStore(b).getState().voiceEngine).toBe("whisperNpu");
      }
      // Explicit whisper stays whisper even when whisperNpu is ready
      const bExplicit = memoryBacking();
      bExplicit.set("settings", JSON.stringify({ voiceEngine: "whisper" }));
      const explicitStore = createSettingsStore(bExplicit);
      migrateVoiceEngine(explicitStore);
      expect(explicitStore.getState().voiceEngine).toBe("whisper");

      // NPU supported + whisperNpu NOT ready (only whisper GPU) -> whisper
      (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper"));
      expect(upgradedVoiceEngine()).toBe("whisper");
      const bGpuOnly = memoryBacking();
      bGpuOnly.set("settings", JSON.stringify({ voiceEngine: "hex" }));
      const gpuStore = createSettingsStore(bGpuOnly);
      migrateVoiceEngine(gpuStore);
      expect(gpuStore.getState().voiceEngine).toBe("whisper");
      expect(createSettingsStore(bGpuOnly).getState().voiceEngine).toBe("whisper");
      // Cohere Nano is offered again, so a saved nano setting stays nano
      const bNano = memoryBacking();
      bNano.set("settings", JSON.stringify({ voiceEngine: "nano" }));
      expect(createSettingsStore(bNano).getState().voiceEngine).toBe("nano");

      // NPU not supported (even if whisperNpu reports ready) -> whisper
      (HarnsVoice.npuSupported as jest.Mock).mockReturnValue(false);
      (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper", "whisperNpu"));
      expect(upgradedVoiceEngine()).toBe("whisper");
      const bNoNpu = memoryBacking();
      bNoNpu.set("settings", JSON.stringify({ voiceEngine: "hex" }));
      const noNpuStore = createSettingsStore(bNoNpu);
      migrateVoiceEngine(noNpuStore);
      expect(noNpuStore.getState().voiceEngine).toBe("whisper");
    } finally {
      (HarnsVoice.npuSupported as jest.Mock).mockImplementation(prevNpu ?? (() => false));
      (HarnsVoice.modelState as jest.Mock).mockImplementation(prevState ?? withReady());
    }
  });
});

describe("Whisper's hints", () => {
  it("counts tokens conservatively: never fewer than Whisper's tokenizer would", () => {
    // Whisper's tokenizer: "hilltop" 2-3, "-" 1, "compute" 1-2; ours rounds every piece up
    expect(tokensIn("hilltop-compute")).toBeGreaterThanOrEqual(5);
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
    const hints = buildHints({ machines: ["hilltop", "hilltop-compute"], names: ["immich", "ripple"], folder: "/srv/work/harns/", recent: ["see Composer.tsx"] });
    expect(hints).toBe("Composer.tsx, ripple, immich, harns, hilltop-compute, hilltop");
  });
  it("stays within Whisper's prompt budget, dropping the least important first", () => {
    const recent = [Array.from({ length: 300 }, (_, i) => `file${i}.tsx`).join(" ")];
    const hints = buildHints({ machines: ["hilltop-compute"], folder: "~/code/harns", recent });
    expect(tokensIn(hints)).toBeLessThanOrEqual(HINT_BUDGET); // its commas counted too
    expect(hints.endsWith("harns, hilltop-compute")).toBe(true);
    // the newest conversation words are kept over older ones
    expect(hints).toContain("file299.tsx");
    expect(hints).not.toContain("file0.tsx");
  });
  it("never lets control-token text through, and drops repeats", () => {
    expect(buildHints({ machines: ["<|endoftext|>", "hilltop", "Hilltop"] })).toBe("hilltop, endoftext");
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
  it("start hands hints for background pieces, and stop hands fresh hints and trims the words", async () => {
    let folder = "a";
    (HarnsVoice.stop as jest.Mock).mockResolvedValueOnce(heard("  restart immich "));
    const rec = phoneRecording(() => "whisper", () => folder);
    await rec.start();
    expect(HarnsVoice.start).toHaveBeenCalledWith("whisper", "a");
    folder = "harns";
    expect(await rec.stop()).toBe("restart immich");
    expect(HarnsVoice.stop).toHaveBeenCalledWith("harns");
  });
  it("a change of model counts from the next dictation, and each asks only whether its own is there", async () => {
    let model: "whisper" | "whisperNpu" = "whisper";
    const rec = phoneRecording(() => model, () => "");
    await rec.start();
    model = "whisperNpu";
    await expect(rec.start()).rejects.toMatchObject({ code: "noModel" }); // Whisper's on the phone, whisperNpu isn't
    (HarnsVoice.modelState as jest.Mock).mockImplementation(withReady("whisper", "whisperNpu"));
    await rec.start();
    expect((HarnsVoice.start as jest.Mock).mock.calls).toEqual([["whisper", null], ["whisperNpu", null]]);
  });
  it("the hints put cohere2bNpu's spelling right; Whisper and Whisper on NPU get the hints in their prompt and stay as they came", async () => {
    const rec = phoneRecording(() => "cohere2bNpu", () => "AgentScreen.tsx, --children, devbox");
    (HarnsVoice.stop as jest.Mock)
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Dev Box for the children.", "cohere2bNpu"))
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Dev Box."))
      .mockResolvedValueOnce(heard("Open agent screen.tsx on Dev Box.", "whisperNpu"));
    expect(await rec.stop()).toBe("Open AgentScreen.tsx on devbox for the children.");
    expect(await rec.stop()).toBe("Open agent screen.tsx on Dev Box.");
    expect(await rec.stop()).toBe("Open agent screen.tsx on Dev Box.");
    expect((HarnsVoice.stop as jest.Mock).mock.calls[2]).toEqual(["AgentScreen.tsx, --children, devbox"]);
  });
  it("Cohere Nano takes no hints, so its spelling is put right after what it heard", async () => {
    const rec = phoneRecording(() => "nano", () => "AgentScreen.tsx, hilltop");
    (HarnsVoice.stop as jest.Mock).mockResolvedValueOnce(heard("Open agent screen.tsx on Hill Top.", "nano"));
    expect(await rec.stop()).toBe("Open AgentScreen.tsx on hilltop.");
  });
  it("a Cohere 2B dictation another model rescued is spelled as that model's: Whisper had the hints, Cohere Nano didn't", async () => {
    const rec = phoneRecording(() => "cohere2bNpu", () => "AgentScreen.tsx, devbox");
    (HarnsVoice.stop as jest.Mock)
      .mockResolvedValueOnce(heard("Open agent screen.tsx.", "cohere2bNpu", { fellBack: true, fallbackModel: "whisper" }))
      .mockResolvedValueOnce(heard("Open agent screen.tsx.", "cohere2bNpu", { fellBack: true, processor: "CPU", fallbackModel: "nano" }));
    expect(await rec.stop()).toBe("Open agent screen.tsx.");
    expect(await rec.stop()).toBe("Open AgentScreen.tsx.");
  });
  it("keeps the last dictation's model, times and fallback flag, never its words; one that heard nothing changes nothing", async () => {
    (HarnsVoice.stop as jest.Mock)
      .mockResolvedValueOnce(heard("restart immich", "whisper"))
      .mockResolvedValueOnce(heard(""))
      .mockResolvedValueOnce(heard("restart immich", "whisperNpu", { fellBack: true }));
    const rec = phoneRecording(() => "whisper", () => "");
    await rec.stop();
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent" });
    expect(useDictation.getState().last).toEqual({ model: "whisper", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false, processor: "GPU" });
    await rec.stop();
    expect(useDictation.getState().last).toEqual({ model: "whisperNpu", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: true, processor: "GPU" });
  });
  it("says how the last dictation went, including where it ran and an NPU fallback", () => {
    expect(dictationLine({ model: "whisper", audioMs: 11_000, ms: 1_020, waitMs: 3, processor: "CPU" })).toBe("Whisper on CPU: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "whisper", audioMs: 2_960, ms: 3_080, waitMs: 2_240, processor: "GPU" })).toBe("Whisper on GPU: 3.0 s of speech in 3.1 s, after 2.2 s loading the model");
    expect(dictationLine({ model: "whisperNpu", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false, processor: "NPU" })).toBe("Whisper on NPU: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" })).toBe("Whisper on NPU (NPU fell back) on GPU: 11 s of speech in 3.2 s");
    expect(dictationLine({ model: "whisperNpu", audioMs: 2_960, ms: 3_200, waitMs: 1_500, fellBack: true, processor: "CPU" })).toBe("Whisper on NPU (NPU fell back) on CPU: 3.0 s of speech in 3.2 s, after 1.5 s loading the model");
    expect(dictationLine({ model: "whisperSmall", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false, processor: "CPU" })).toBe("Whisper Small on CPU: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "nano", audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false, processor: "CPU" })).toBe("Cohere Nano on CPU: 11 s of speech in 1.0 s");
    expect(dictationLine({ model: "cohere2bNpu", audioMs: 11_000, ms: 730, waitMs: 0, fellBack: false, processor: "NPU" })).toBe("Cohere 2B on NPU: 11 s of speech in 0.7 s");
    expect(dictationLine({ model: "cohere2bNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU", fallbackModel: "whisper" })).toBe("Cohere 2B on NPU (fell back to Whisper) on GPU: 11 s of speech in 3.2 s");
    expect(dictationLine({ model: "cohere2bNpu", audioMs: 11_000, ms: 1_200, waitMs: 0, fellBack: true, processor: "CPU", fallbackModel: "nano" })).toBe("Cohere 2B on NPU (fell back to Cohere Nano) on CPU: 11 s of speech in 1.2 s");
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
    expect([sizeLabel(8_321_920), sizeLabel(619_628_096), sizeLabel(1_625_935_488), sizeLabel(0)]).toEqual(["8.3 MB", "620 MB", "1.6 GB", "0 MB"]);
  });
});
