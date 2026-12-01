import { act, render } from "@testing-library/react-native";
import { AccessibilityInfo, Text } from "react-native";
import { bobPose, fadePose, introPose, INTRO_STAGGER } from "./logo-keyframes";
import { Splash, SPLASH, SPLASH_FADE_MS, SPLASH_MS } from "./Splash";
import { ink, loopFor, presetFor } from "./orb-model";
import { SCENES, sceneArt } from "./scene-art";
import { useMotion } from "./useMotion";

describe("motion", () => {
  it("useMotion turns off when Android's reduce motion is on", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    function Probe() { return <Text>{useMotion() ? "animate" : "still"}</Text>; }
    const view = await render(<Probe />);
    await act(async () => {});
    expect(view.getByText("still")).toBeTruthy();
  });

  it("logo bob: each panel peaks 18 units up half a period after its delay", () => {
    expect(bobPose(-1000 + 1500, 0).dy).toBeCloseTo(-18, 3);
    expect(bobPose(-1000, 0).dy).toBeCloseTo(0, 5);
  });
  it("logo intro: every panel starts flat, then each rises in turn back to front", () => {
    for (let i = 0; i < 5; i++) expect(introPose(0, i).dy).toBeCloseTo(0, 5);
    expect(introPose(INTRO_STAGGER, 0).dy).toBeLessThan(0);
    expect(introPose(INTRO_STAGGER, 1).dy).toBeCloseTo(0, 5);
    expect(introPose(4 * INTRO_STAGGER + 1500, 4).dy).toBeCloseTo(-18, 3);
  });
  it("splash matches app.json's native splash and hands over once laid out, then goes", async () => {
    const plugin = require("../../../app.json").expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-splash-screen")[1];
    expect(plugin).toMatchObject({ backgroundColor: SPLASH.background, imageWidth: SPLASH.logo });
    jest.useFakeTimers();
    const shown = jest.fn();
    const view = await render(<Splash onShown={shown} />);
    view.getByTestId("splash").props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 1, height: 1 } } });
    expect(shown).toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(SPLASH_MS + SPLASH_FADE_MS + 50); });
    expect(view.queryByTestId("splash")).toBeNull();
    jest.useRealTimers();
  });
  it("logo fade: in by 19%, held at 50%, gone in the pause at 80%", () => {
    expect(fadePose(0.5 * 2350, 0)).toEqual({ dx: 0, dy: 0, opacity: 1 });
    expect(fadePose(0.8 * 2350, 0).opacity).toBe(0);
    expect(fadePose(0.19 * 2350, 0).opacity).toBeCloseTo(1, 5);
  });

  it("orbs use preset 20 for agents and 64 for Home's shaping orb", () => {
    expect(presetFor("working")).toBe(20);
    expect(presetFor("shaping")).toBe(64);
  });
  it("orb loops are computed once and reused", () => {
    expect(loopFor("listening")).toBe(loopFor("listening"));
    expect(loopFor("listening").frames).toBe(134);
  });
  it("orb ink mirrors the paper value as a gray with its alpha", () => {
    expect(ink(1, 0.5)).toBe("rgba(255,255,255,0.5)");
    expect(ink(0, 2)).toBe("rgba(0,0,0,1)");
  });

  it("only the three approved scenes exist (no Jellyfish)", () => {
    expect([...SCENES]).toEqual(["shark", "sky", "rain"]);
  });
  it("scenes are deterministic and fill their grid", () => {
    const a = sceneArt("shark", 40, 30, 3);
    expect(a).toBe(sceneArt("shark", 40, 30, 3));
    expect(a.split("\n")).toHaveLength(30);
    expect(a.replace(/\s/g, "").length).toBeGreaterThan(20);
  });
});

describe("cubicBezier", () => {
  const { cubicBezier } = require("./logo-keyframes");
  it("matches the curve's ends and CSS ease-in-out's midpoint", () => {
    expect(cubicBezier(0.42, 0, 0.58, 1, 0)).toBeCloseTo(0, 5);
    expect(cubicBezier(0.42, 0, 0.58, 1, 1)).toBeCloseTo(1, 5);
    expect(cubicBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 4);
  });
});
