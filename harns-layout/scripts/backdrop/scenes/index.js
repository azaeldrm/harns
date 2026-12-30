import { SCENE_NAMES } from "../../../src/shared/backdrop-scenes.js";
import { SharksScene } from "./sharks/scene.js";
import { SkyScene } from "./sky.js";
import { RainScene } from "./rain.js";

const MAKE = {
  sharks: () => new SharksScene(),
  sky: () => new SkyScene(),
  rain: () => new RainScene(),
};

export const SCENES = SCENE_NAMES.map(s => ({ ...s, make: MAKE[s.id] }));

export const sceneFor = id => SCENES.find(s => s.id === id) ?? SCENES[0];
