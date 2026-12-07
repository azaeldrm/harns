import { HarnsVoice } from "harns-voice";
import { emit } from "@/testing/harns-voice-mock";
import { HINT_BUDGET, VOICE_LINES, buildHints, canDictate, chooseEngine, dictate, phoneRecording, recentTexts, sizeLabel, techWords, tokensIn, withSaid, insertSaid } from "./voice";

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
  const base = { enabled: true, prefer: "phone" as const, modelReady: false, hex: true };
  it("Whisper on the phone once its model is there", () => {
    expect(chooseEngine({ ...base, modelReady: true })).toBe("phone");
  });
  it("without the model, still the phone (its tap offers the download) until Use Hex says otherwise", () => {
    expect(chooseEngine(base)).toBe("phone");
    expect(chooseEngine({ ...base, hexMeanwhile: true })).toBe("hex");
    expect(chooseEngine({ ...base, hexMeanwhile: true, hex: false })).toBe("phone");
  });
  it("Hex chosen: Hex while it answers, else the phone's model, else no mic", () => {
    expect(chooseEngine({ ...base, prefer: "hex" })).toBe("hex");
    expect(chooseEngine({ ...base, prefer: "hex", hex: false, modelReady: true })).toBe("phone");
    expect(chooseEngine({ ...base, prefer: "hex", hex: false })).toBeNull();
  });
  it("no mic with voice input off", () => {
    expect(chooseEngine({ ...base, enabled: false, modelReady: true })).toBeNull();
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
  const ready = { status: "ready", percent: 100, problem: null, bytes: 1, size: 1 };
  beforeEach(() => {
    check = jest.spyOn(PermissionsAndroid, "check").mockResolvedValue(true);
    request = jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
    jest.clearAllMocks();
    (HarnsVoice.modelState as jest.Mock).mockReturnValue(ready);
  });
  afterAll(() => (HarnsVoice.modelState as jest.Mock).mockReturnValue({ status: "absent", percent: 0, problem: null, bytes: 0, size: 886_381_728 }));
  it("asks for the microphone the first time, then records", async () => {
    check.mockResolvedValueOnce(false);
    await phoneRecording(() => "").start();
    expect(request).toHaveBeenCalled();
    expect(HarnsVoice.start).toHaveBeenCalled();
  });
  it("no microphone permission: says so, without recording", async () => {
    check.mockResolvedValueOnce(false); request.mockResolvedValueOnce("never_ask_again");
    await expect(phoneRecording(() => "").start()).rejects.toMatchObject({ code: "permission", message: VOICE_LINES.permission });
    expect(HarnsVoice.start).not.toHaveBeenCalled();
  });
  it("the model not downloaded: its own line, before asking for the microphone", async () => {
    (HarnsVoice.modelState as jest.Mock).mockReturnValueOnce({ status: "downloading", percent: 5, problem: null, bytes: 1, size: 2 });
    check.mockResolvedValueOnce(false);
    await expect(phoneRecording(() => "").start()).rejects.toMatchObject({ code: "noModel" });
    expect(request).not.toHaveBeenCalled();
    expect(HarnsVoice.start).not.toHaveBeenCalled();
    // and if it went meanwhile (deleted), the engine says so
    (HarnsVoice.start as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("x"), { code: "noModel" }));
    await expect(phoneRecording(() => "").start()).rejects.toMatchObject({ code: "noModel" });
  });
  it("stop hands Whisper the hints as they are then, and gives back the words trimmed", async () => {
    let folder = "a";
    (HarnsVoice.stop as jest.Mock).mockResolvedValueOnce("  restart immich ");
    const rec = phoneRecording(() => folder);
    folder = "harns";
    expect(await rec.stop()).toBe("restart immich");
    expect(HarnsVoice.stop).toHaveBeenCalledWith("harns");
  });
  it("nothing heard, or an empty transcript: Nothing heard; a failure: Transcription failed", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("x"), { code: "silent" })).mockResolvedValueOnce(" ").mockRejectedValueOnce(new Error("boom"));
    const rec = phoneRecording(() => "");
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent", message: "Nothing heard." });
    await expect(rec.stop()).rejects.toMatchObject({ code: "silent" });
    await expect(rec.stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (no code: boom). Try again." });
  });
  it("a failed transcription says why, from the engine's reason in brackets", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("Transcription failed (out of memory)"), { code: "failed" }))
      .mockRejectedValueOnce(Object.assign(new Error("Transcription failed (UnsatisfiedLinkError: dlopen failed)"), { code: "failed" }));
    const rec = phoneRecording(() => "");
    await expect(rec.stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (out of memory). Try again." });
    await expect(rec.stop()).rejects.toMatchObject({ message: "Transcription failed (UnsatisfiedLinkError: dlopen failed). Try again." });
  });
  it("an unknown code says its code and message", async () => {
    (HarnsVoice.stop as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("Call rejected → Caused by: x"), { code: "ERR_UNEXPECTED" }));
    await expect(phoneRecording(() => "").stop()).rejects.toMatchObject({ code: "failed", message: "Transcription failed (ERR_UNEXPECTED: Call rejected → Caused by: x). Try again." });
  });
  it("cancelled meanwhile: null, no line", async () => {
    expect(await phoneRecording(() => "").stop()).toBeNull();
  });
  it("passes the recorder's level on until unsubscribed", () => {
    const fn = jest.fn();
    const off = phoneRecording(() => "").onLevel(fn);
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
