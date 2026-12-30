import { World, SHARK_NODES } from "../../vendor/ascii-sharks/world.js";
import { SHARK_SPEED } from "./config.js";
import { DESIGN_WIDTH, DESIGN_HEIGHT } from "../../config.js";

/** The small fish the designed frame carried, and how strongly sharks are clamped by length. */
const DESIGN_FISH = 85;
const sharkBase = side => Math.max(170, Math.min(430, side * 0.44));

export class Sea extends World {
  stepSharks(dt) { super.stepSharks(dt * SHARK_SPEED); }

  resize(width, height, cw, ch) {
    if (this.width === 0) {
      const area = width * height, design = DESIGN_WIDTH * DESIGN_HEIGHT;
      this.fishCount = Math.min(340, Math.max(DESIGN_FISH, Math.round(DESIGN_FISH * area / design)));
    }
    super.resize(width, height, cw, ch);
  }

  /**
   * Sizes the sharks as the designed 480 × 272 frame did: their length follows its shorter side, so a taller clip shows
   * them no larger, while their orbits (seeded from this world's shorter side) span its height.
   */
  seed() {
    super.seed();
    const k = sharkBase(Math.min(DESIGN_WIDTH, DESIGN_HEIGHT)) / sharkBase(Math.min(this.width, this.height));
    if (Math.abs(k - 1) < 1e-3) return;
    for (const sh of this.sharks) {
      sh.length *= k;
      const seg = sh.length / (SHARK_NODES - 1), hx = sh.nodes[0], hy = sh.nodes[1];
      for (let n = 1; n < SHARK_NODES; n++) {
        sh.nodes[n * 2] = hx - Math.cos(sh.heading) * seg * n;
        sh.nodes[n * 2 + 1] = hy - Math.sin(sh.heading) * seg * n;
      }
    }
  }
}
