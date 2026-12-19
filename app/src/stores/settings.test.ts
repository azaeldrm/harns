import { memoryBacking } from "@/storage/backing";
import { DEFAULT_SETTINGS, createSettingsStore } from "./settings";

describe("settings store", () => {
  it("starts from the SPEC §8 defaults", () => {
    const s = createSettingsStore(memoryBacking()).getState();
    expect(s.colors).toBe("mono");
    expect(s.watchIdleStopMin).toBe(5);
    expect(s.watchMaxHours).toBe(4);
    expect(s.notifyDone).toBe(true);
    expect(s.voiceMobileData).toBe(false);
    expect(s.statsParts).toEqual({});
    expect(s.modelsStyle).toBe("column");
    expect(s.modelsSpan).toBe("14");
  });
  it("defaults missing voiceMobileData to false without bumping settings version, ignores the old voiceStream, and persists changes", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", notifyDone: false, voiceStream: false, version: 2 }));
    const s = createSettingsStore(b).getState();
    expect(s.voiceMobileData).toBe(false);
    expect("voiceStream" in s).toBe(false);
    expect(s.notifyDone).toBe(false);
    expect(s.version).toBe(2);
    s.update({ voiceMobileData: true });
    const reloaded = createSettingsStore(b).getState();
    expect(reloaded.voiceMobileData).toBe(true);
  });
  it("persists changes across a new store on the same backing", () => {
    const b = memoryBacking();
    createSettingsStore(b).getState().update({ colors: "lively", notifyDone: false });
    const again = createSettingsStore(b).getState();
    expect(again.colors).toBe("lively");
    expect(again.notifyDone).toBe(false);
    expect(again.openAsChat).toBe(DEFAULT_SETTINGS.openAsChat);
  });
  it("settings saved before finished-agent notifications defaulted on get them turned on, once", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", notifyDone: false }));
    const s = createSettingsStore(b).getState();
    expect(s.notifyDone).toBe(true);
    expect(s.colors).toBe("harns");
    s.update({ notifyDone: false }); // turned off again afterwards: that choice stays
    expect(createSettingsStore(b).getState().notifyDone).toBe(false);
  });
  it("the on-phone engine from before there were multiple models, the removed engine (hex) and unknown values fall back to Whisper; Whisper Small, Cohere Nano, whisperNpu and cohere2bNpu stay as chosen", () => {
    const b = memoryBacking();
    const engine = (voiceEngine?: string) => { b.set("settings", JSON.stringify({ voiceEngine })); return createSettingsStore(b).getState().voiceEngine; };
    expect([engine(), engine("phone"), engine("hex"), engine("nano"), engine("whisperNpu"), engine("whisperSmall"), engine("cohere2bNpu"), engine("parrot")])
      .toEqual(["whisper", "whisper", "whisper", "nano", "whisperNpu", "whisperSmall", "cohere2bNpu", "whisper"]);
  });
  it("runs a one-time voice engine upgrade only for the removed engine (hex), and cancels it if the user picks manually first", () => {
    for (const old of ["hex"]) {
      const b = memoryBacking();
      b.set("settings", JSON.stringify({ voiceEngine: old }));
      const store = createSettingsStore(b);
      const choose = jest.fn(() => "whisperNpu" as const);
      store.getState().upgradeVoiceEngine(choose);
      expect(choose).toHaveBeenCalledTimes(1);
      expect(store.getState().voiceEngine).toBe("whisperNpu");
      expect(createSettingsStore(b).getState().voiceEngine).toBe("whisperNpu");
      // idempotent: second call does nothing
      store.getState().upgradeVoiceEngine(jest.fn(() => "whisper" as const));
      expect(store.getState().voiceEngine).toBe("whisperNpu");
    }
    // an explicit engine (including Cohere Nano and Whisper Small) is never overwritten by upgradeVoiceEngine
    for (const kept of ["whisper", "whisperNpu", "whisperSmall", "nano"]) {
      const b = memoryBacking();
      b.set("settings", JSON.stringify({ voiceEngine: kept }));
      const store = createSettingsStore(b);
      const choose = jest.fn(() => "whisperNpu" as const);
      store.getState().upgradeVoiceEngine(choose);
      expect(choose).not.toHaveBeenCalled();
      expect(store.getState().voiceEngine).toBe(kept);
    }
    // manual voiceEngine update before upgradeVoiceEngine cancels pending upgrade
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ voiceEngine: "hex" }));
    const store = createSettingsStore(b);
    store.getState().update({ voiceEngine: "whisper" });
    const choose = jest.fn(() => "whisperNpu" as const);
    store.getState().upgradeVoiceEngine(choose);
    expect(choose).not.toHaveBeenCalled();
    expect(store.getState().voiceEngine).toBe("whisper");
  });
  it("the terminal's text size defaults to 12 sp, persists, and stays within 8..24", () => {
    const b = memoryBacking();
    const store = createSettingsStore(b);
    expect(store.getState().terminalFontSize).toBe(12);
    store.getState().update({ terminalFontSize: 14 });
    expect(createSettingsStore(b).getState().terminalFontSize).toBe(14);
    store.getState().update({ terminalFontSize: 40 });
    expect(store.getState().terminalFontSize).toBe(24);
    expect(createSettingsStore(b).getState().terminalFontSize).toBe(24);
    const read = (terminalFontSize: unknown) => { b.set("settings", JSON.stringify({ terminalFontSize })); return createSettingsStore(b).getState().terminalFontSize; };
    expect([read(2), read(99), read(12.6), read("13"), read(null)]).toEqual([8, 24, 13, 12, 12]);
  });
  it("ignores unknown keys, including a persisted devVoiceModels from an earlier build", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", voiceEngine: "cohere2bNpu", devVoiceModels: true, jellyfish: true, animatedBackground: true, scene: "shark" }));
    const s = createSettingsStore(b).getState() as unknown as Record<string, unknown>;
    expect(s.colors).toBe("harns");
    expect(s.voiceEngine).toBe("cohere2bNpu");
    expect(s.devVoiceModels).toBeUndefined();
    expect(s.jellyfish).toBeUndefined();
    expect(s.scene).toBeUndefined(); // the animated backgrounds were removed; kept settings from before drop them
  });
  it("keeps the chosen app and chat fonts, and falls back to the defaults for ones it doesn't offer", () => {
    const b = memoryBacking();
    createSettingsStore(b).getState().update({ appFont: "Serif", chatFont: "JetBrains Mono" });
    expect(createSettingsStore(b).getState()).toMatchObject({ appFont: "Serif", chatFont: "JetBrains Mono" });
    b.set("settings", JSON.stringify({ appFont: "Comic Sans", chatFont: "Papyrus" }));
    expect(createSettingsStore(b).getState()).toMatchObject({ appFont: "Geist", chatFont: "default" });
  });
  it("the one interface font saved before becomes both the app font and the chat font", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ font: "Serif", colors: "harns", version: 2 }));
    const store = createSettingsStore(b);
    expect(store.getState()).toMatchObject({ appFont: "Serif", chatFont: "Serif", colors: "harns" });
    // from the next save on, only the two new settings are kept, and picking one leaves the other
    store.getState().update({ appFont: "System" });
    expect(JSON.parse(b.getString("settings")!)).not.toHaveProperty("font");
    expect(createSettingsStore(b).getState()).toMatchObject({ appFont: "System", chatFont: "Serif" });
    b.set("settings", JSON.stringify({ font: "Comic Sans" }));
    expect(createSettingsStore(b).getState()).toMatchObject({ appFont: "Geist", chatFont: "default" });
  });
  it("drops the old usagePlace key when loading saved settings, and keeps valid stats settings", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", usagePlace: "off", version: 2 }));
    const s = createSettingsStore(b).getState() as unknown as Record<string, unknown>;
    expect(s.colors).toBe("harns");
    expect(s.usagePlace).toBeUndefined();
    expect(s.statsParts).toEqual({});
    expect(s.modelsStyle).toBe("column");
    expect(s.modelsSpan).toBe("14");

    createSettingsStore(b).getState().update({ statsParts: { containers: true, today: false }, modelsStyle: "bars", modelsSpan: "30" });
    expect(createSettingsStore(b).getState()).toMatchObject({
      statsParts: { containers: true, today: false },
      modelsStyle: "bars",
      modelsSpan: "30",
    });

    b.set("settings", JSON.stringify({ statsParts: { today: "yes", bogus: true, week: true }, modelsStyle: "pie", modelsSpan: "decade" }));
    expect(createSettingsStore(b).getState()).toMatchObject({
      statsParts: { week: true },
      modelsStyle: "column",
      modelsSpan: "14",
    });
  });
});
