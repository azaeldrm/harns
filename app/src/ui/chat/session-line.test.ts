import claudeCode from "@harns/core/model/harnesses/claude-code.js";
import pi from "@harns/core/model/harnesses/pi.js";
import { screenValue, sessionLine } from "./session-line";

describe("the line under the composer", () => {
  const meta = { model: "claude-opus-5-5", effort: "medium", mode: "auto", context: 50000 };

  it("shows Claude Code's model, effort, mode and context left, each switchable", () => {
    const l = sessionLine(meta, claudeCode);
    expect(l.model?.text).toBe("Opus 5.5");
    expect(l.model?.choices.find((c) => c.on)?.text).toBe("Opus 5.5");
    expect(l.model?.choices.find((c) => c.text === "Sonnet 5.5")?.line).toBe("/model sonnet");
    expect(l.effort).toMatchObject({ text: "medium", cycle: null });
    expect(l.effort?.choices.find((c) => c.key === "high")?.line).toBe("/effort high");
    expect(l.mode).toMatchObject({ text: "Auto", cycle: ["shift+tab"] });
    expect(l.left).toBe("95%");
  });

  it("fills the bolt with the effort's level and knows the next one", () => {
    const l = sessionLine(meta, claudeCode);
    expect(l.effort?.level).toBeCloseTo(0.25);
    expect(l.effort?.next?.line).toBe("/effort high");
    expect(sessionLine({ ...meta, effort: "max" }, claudeCode).effort).toMatchObject({ level: 1, next: { key: "low" } });
  });

  it("knows each mode's key for its icon, from the log or the name on screen", () => {
    expect(sessionLine(meta, claudeCode).mode).toMatchObject({ key: "auto", full: "Auto mode" });
    expect(sessionLine(meta, claudeCode, { mode: { logged: "auto", text: "Accept edits" } }).mode?.key).toBe("acceptEdits");
    expect(sessionLine(meta, claudeCode).share).toBe(95);
  });

  it("cycles Pi's thinking level instead of listing it", () => {
    const l = sessionLine({ model: "gpt-5.5", effort: "high" }, pi);
    expect(l.effort).toMatchObject({ text: "high", cycle: ["shift+tab"], choices: [] });
    expect(l.model?.choices).toEqual([]);
  });

  it("shows what the screen said after a tap until the log catches up", () => {
    expect(sessionLine(meta, claudeCode, { mode: { logged: "auto", text: "Plan mode" } }).mode?.text).toBe("Plan");
    expect(sessionLine({ ...meta, mode: "plan" }, claudeCode, { mode: { logged: "auto", text: "Accept edits" } }).mode?.text).toBe("Plan");
  });

  it("leaves out what the session doesn't know", () => {
    expect(sessionLine({}, claudeCode)).toMatchObject({ model: null, effort: null, mode: null, left: null });
  });

  it("reads a mode off the harness's screen", () => {
    const screen = "…\n  ⏵⏵ accept edits on (shift+tab to cycle)\n";
    expect(screenValue(claudeCode.switching.screenMode, screen)).toBe("Accept edits");
    expect(screenValue(claudeCode.switching.screenMode, "nothing", true)).toBeNull();
  });
});
