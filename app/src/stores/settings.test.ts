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
    expect(s.foldedAgents).toBe(true);
  });
  it("defaults missing foldedAgents to true without bumping settings version, persists false, and normalizes non-false values", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", version: 2 }));
    const s = createSettingsStore(b).getState();
    expect(s.foldedAgents).toBe(true);
    expect(s.version).toBe(2);

    s.update({ foldedAgents: false });
    expect(createSettingsStore(b).getState().foldedAgents).toBe(false);

    const read = (foldedAgents: unknown) => {
      b.set("settings", JSON.stringify({ foldedAgents, version: 2 }));
      return createSettingsStore(b).getState().foldedAgents;
    };
    expect([read(undefined), read(null), read("no"), read(0), read(1), read(true), read(false)]).toEqual([
      true, true, true, true, true, true, false,
    ]);

    s.update({ foldedAgents: null as unknown as boolean });
    expect(createSettingsStore(b).getState().foldedAgents).toBe(true);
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
  it("maps retired voice engine ids synchronously at load and falls back to Whisper for unknown values", () => {
    const b = memoryBacking();
    const load = (voiceEngine?: string) => {
      b.set("settings", JSON.stringify({ voiceEngine }));
      const engine = createSettingsStore(b).getState().voiceEngine;
      const persisted = JSON.parse(b.getString("settings")!).voiceEngine;
      return [engine, persisted];
    };
    expect(load(undefined)).toEqual(["whisper", undefined]);
    expect(load("phone")).toEqual(["whisper", "whisper"]);
    expect(load("hex")).toEqual(["whisper", "whisper"]);
    expect(load("whisperNpu")).toEqual(["whisper", "whisper"]);
    expect(load("cohere2bNpu")).toEqual(["cohere2b", "cohere2b"]);
    expect(load("parrot")).toEqual(["whisper", "whisper"]);
    for (const kept of ["whisper", "whisperSmall", "nano", "cohere2b"]) {
      expect(load(kept)).toEqual([kept, kept]);
    }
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
  it("the terminal key bar defaults to include enter, persists, and sanitises saved lists", () => {
    const b = memoryBacking();
    const store = createSettingsStore(b);
    expect(store.getState().terminalKeys).toEqual(["esc", "↑", "↓", "←", "→", "enter", "ctrl", "alt", "tab", "/", "|", "~"]);
    store.getState().update({ terminalKeys: ["enter", "esc", "enter", "bogus", "shift+tab"] });
    expect(store.getState().terminalKeys).toEqual(["enter", "esc", "shift+tab"]);
    expect(createSettingsStore(b).getState().terminalKeys).toEqual(["enter", "esc", "shift+tab"]);

    const read = (terminalKeys: unknown) => { b.set("settings", JSON.stringify({ terminalKeys })); return createSettingsStore(b).getState().terminalKeys; };
    expect(read(undefined)).toEqual(DEFAULT_SETTINGS.terminalKeys);
    expect(read(null)).toEqual(DEFAULT_SETTINGS.terminalKeys);
    expect(read("enter")).toEqual(DEFAULT_SETTINGS.terminalKeys);
    expect(read([])).toEqual(DEFAULT_SETTINGS.terminalKeys);
    expect(read(["bogus", 123])).toEqual(DEFAULT_SETTINGS.terminalKeys);
    expect(read(["home", "end", "home", "nope", "del"])).toEqual(["home", "end", "del"]);
  });
  it("ignores unknown keys, including a persisted devVoiceModels from an earlier build", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", voiceEngine: "cohere2b", devVoiceModels: true, jellyfish: true, animatedBackground: true, scene: "shark" }));
    const s = createSettingsStore(b).getState() as unknown as Record<string, unknown>;
    expect(s.colors).toBe("harns");
    expect(s.voiceEngine).toBe("cohere2b");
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
