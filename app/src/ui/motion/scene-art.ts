/** The chat's drifting ASCII backdrops, as approved in the visual revamp: Sharks (default), Night sky, Rain. */
export type SceneKind = "shark" | "sky" | "rain";
export const SCENES: readonly SceneKind[] = ["shark", "sky", "rain"];
export const SCENE_NAMES: Record<SceneKind, string> = { shark: "Sharks", sky: "Night sky", rain: "Rain" };

const RAMP = " .:-=+*tS%8#@";

/** A scene as lines of text, `W`×`H` characters, deterministic for a seed (placed by proportion, so any size works). */
export function sceneArt(kind: SceneKind, W = 64, H = 72, seed = 7): string {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g: string[][] = Array.from({ length: H }, () => Array(W).fill(" "));
  const put = (y: number, x: number, c: string) => { if (y >= 0 && y < H && x >= 0 && x < W) g[y][x] = c; };
  if (kind === "shark") {
    const cy = Math.round(H * 0.3), cx = Math.round(W * 0.47), L = Math.round(W * 0.31);
    for (let k = 0; k < W * H * 0.01; k++) put(Math.floor(rnd() * H), Math.floor(rnd() * W), "o°."[Math.floor(rnd() * 3)]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - cx) / L, dy = (y - cy) / 4;
      if (dx * dx + dy * dy < 1) put(y, x, RAMP[Math.min(12, Math.floor((1 - dx * dx - dy * dy) * 10 + 2))]);
    }
    for (let y = cy - 8; y < cy - 3; y++) for (let x = cx - 2; x < cx - 2 + (y - cy + 9) * 2; x++) put(y, x, "#");
    for (let y = cy - 3; y < cy + 4; y++) for (let x = cx - L - 6; x < cx - L - Math.abs(y - cy); x++) put(y, x, "%");
  } else if (kind === "rain") {
    for (let x = 0; x < W; x++) if (rnd() < 0.35) {
      const y0 = Math.floor(rnd() * H), len = 3 + Math.floor(rnd() * 8);
      for (let y = y0; y < Math.min(H, y0 + len); y++) put(y, x, y === y0 + len - 1 ? "|" : "'");
    }
  } else {
    for (let k = 0; k < W * H * 0.05; k++) put(Math.floor(rnd() * H), Math.floor(rnd() * W), ".·*+"[Math.floor(rnd() * 4)]);
    const mx = Math.round(W * 0.72), my = Math.round(H * 0.14);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (Math.hypot((x - mx) / 2, y - my) < 6 && Math.hypot((x - mx - 3) / 2, y - my + 1) > 5) put(y, x, "@");
    }
  }
  return g.map((r) => r.join("")).join("\n");
}
