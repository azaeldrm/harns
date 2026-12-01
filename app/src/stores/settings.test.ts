import { memoryBacking } from "@/storage/backing";
import { DEFAULT_SETTINGS, createSettingsStore } from "./settings";

describe("settings store", () => {
  it("starts from the SPEC §8 defaults", () => {
    const s = createSettingsStore(memoryBacking()).getState();
    expect(s.colors).toBe("mono");
    expect(s.watchIdleStopMin).toBe(5);
    expect(s.watchMaxHours).toBe(4);
    expect(s.notifyDone).toBe(false);
  });
  it("persists changes across a new store on the same backing", () => {
    const b = memoryBacking();
    createSettingsStore(b).getState().update({ colors: "lively", notifyDone: true });
    const again = createSettingsStore(b).getState();
    expect(again.colors).toBe("lively");
    expect(again.notifyDone).toBe(true);
    expect(again.openAsChat).toBe(DEFAULT_SETTINGS.openAsChat);
  });
  it("ignores unknown keys", () => {
    const b = memoryBacking();
    b.set("settings", JSON.stringify({ colors: "harns", jellyfish: true, animatedBackground: true, scene: "shark" }));
    const s = createSettingsStore(b).getState() as unknown as Record<string, unknown>;
    expect(s.colors).toBe("harns");
    expect(s.jellyfish).toBeUndefined();
    expect(s.scene).toBeUndefined(); // the animated backgrounds were removed; kept settings from before drop them
  });
  it("keeps a chosen interface font, and falls back to Geist for one it doesn't offer", () => {
    const b = memoryBacking();
    createSettingsStore(b).getState().update({ font: "Serif" });
    expect(createSettingsStore(b).getState().font).toBe("Serif");
    b.set("settings", JSON.stringify({ font: "Comic Sans" }));
    expect(createSettingsStore(b).getState().font).toBe("Geist");
  });
});
