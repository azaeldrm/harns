import { appHome } from "herdr";
import * as fs from "fs/promises";
import { register, render } from "./vendor/pele/core.js";
import flowchart from "./vendor/pele/diagrams/flowchart.js";
import sequence from "./vendor/pele/diagrams/sequence.js";
import state from "./vendor/pele/diagrams/state.js";
import klass from "./vendor/pele/diagrams/class.js";
import er from "./vendor/pele/diagrams/er.js";
import gantt from "./vendor/pele/diagrams/gantt.js";
import pie from "./vendor/pele/diagrams/pie.js";
import mindmap from "./vendor/pele/diagrams/mindmap.js";
import timeline from "./vendor/pele/diagrams/timeline.js";
import gitGraph from "./vendor/pele/diagrams/gitGraph.js";
import { hash } from "./hash.js";
import { bake, DIAGRAM_SANS as SANS, DIAGRAM_MONO as MONO } from "./diagram-bake.js";

export { bake };

register(flowchart, sequence, state, klass, er, gantt, pie, mindmap, timeline, gitGraph);

const DIR = "cache/diagrams";
const KEPT = 200;
const KEYS_KEPT = 500;
const entries = new Map();
const queue = [];
let cachedTheme = null;
let cachedThemeColors = null;
let cachedThemeSig = "";
let cachedKeys = new Map();

const onWindows = () => appHome().includes("\\");

/** Where drawn diagrams are kept, as this system writes paths. */
export function diagramDir() {
  return onWindows() ? `${appHome()}\\cache\\diagrams` : `${appHome()}/${DIR}`;
}

/** Pele's variables, as the theme fills them: its colors, and the font families. */
function colorsOf(t) {
  const c = v => String(v ?? "").slice(0, 7);
  return { bg: c(t.background), fg: c(t.foreground), muted: c(t.muted), line: c(t.muted), surface: c(t.surface),
    "surface-alt": c(t.raised), border: c(t.border), accent: c(t.accent), font: SANS, "font-mono": MONO };
}

/** Memoized theme colors and serialized signature for `t`, avoiding per-row JSON.stringify during renders. */
function themeInfo(t) {
  if (t && t === cachedTheme) return { colors: cachedThemeColors, sig: cachedThemeSig };
  const colors = colorsOf(t ?? {});
  const sig = JSON.stringify(colors);
  if (sig !== cachedThemeSig) cachedKeys = new Map();
  cachedTheme = t ?? null;
  cachedThemeColors = colors;
  cachedThemeSig = sig;
  return { colors, sig };
}

/** Stable content+theme hash for `source` in `t`, cached per active theme signature. */
function diagramKey(source, t) {
  const { colors, sig } = themeInfo(t);
  let key = cachedKeys.get(source);
  if (!key) {
    key = hash(`${source}\u0000${sig}`);
    cachedKeys.set(source, key);
    if (cachedKeys.size > KEYS_KEPT) cachedKeys.delete(cachedKeys.keys().next().value);
  }
  return { key, colors };
}

/** Width and height from a baked SVG's root tag, or null when missing or unusable. */
function svgSize(svg) {
  const head = /^<svg\b[^>]*>/.exec(svg)?.[0];
  if (!head) return null;
  const w = Number(/\bwidth="([\d.]+)"/.exec(head)?.[1]);
  const h = Number(/\bheight="([\d.]+)"/.exec(head)?.[1]);
  if (w > 0 && h > 0) return { width: w, height: h };
  const vb = /\bviewBox="[^"]*?\s+([\d.]+)\s+([\d.]+)"/.exec(head);
  const vw = Number(vb?.[1]), vh = Number(vb?.[2]);
  return vw > 0 && vh > 0 ? { width: vw, height: vh } : null;
}

/** Pure lookup for `source` in this theme: never queues off-screen diagrams for drawing. */
export function peekDiagram(source, t) {
  const { key } = diagramKey(source, t);
  const e = entries.get(key);
  if (!e) return { key, state: "unseen" };
  return e;
}

/** The diagram for `source` in this theme: queued for drawing the first time it's asked for. */
export function diagramFor(source, t) {
  const { key, colors } = diagramKey(source, t);
  let e = entries.get(key);
  if (!e) {
    e = { key, source, colors, state: "queued" };
    entries.set(key, e);
    queue.push(e);
    while (entries.size > KEPT) entries.delete(entries.keys().next().value);
  }
  return e;
}

export function hasQueuedDiagrams() { return queue.length > 0; }

/** Reads a previously baked SVG from disk when present, returning null if missing or unreadable. */
async function readCachedSvg(file) {
  try { return await fs.readFile(file, "utf8"); }
  catch { return null; }
}

/**
 * Resolves queued diagrams: reuses already-baked SVGs from disk without running Pele, and draws uncached ones with
 * Pele within `budgetMs` of synchronous layout time (at least one uncached diagram per batch).
 */
export async function renderQueuedDiagrams(budgetMs = 40) {
  const dir = diagramDir();
  const sep = onWindows() ? "\\" : "/";
  const fresh = [];
  let ready = 0, spent = 0;
  while (queue.length) {
    const e = queue.shift();
    const kept = await readCachedSvg(`${dir}${sep}${e.key}.svg`);
    const size = kept ? svgSize(kept) : null;
    if (size) {
      Object.assign(e, { state: "ready", rel: `${DIR}/${e.key}.svg`, width: size.width, height: size.height });
      ready++;
      continue;
    }
    if (fresh.length > 0 && spent >= budgetMs) {
      queue.unshift(e);
      break;
    }
    const t0 = Date.now();
    try { fresh.push([e, render(e.source, { fontFamily: "Geist" })]); }
    catch (err) { Object.assign(e, { state: "failed", error: String(err?.message ?? err).split("\n")[0] }); fresh.push([e, null]); }
    spent += Date.now() - t0;
    if (spent >= budgetMs) break;
  }
  if (!fresh.length) return ready;
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
  await Promise.all(fresh.filter(([, r]) => r).map(async ([e, r]) => {
    try {
      await fs.writeFile(`${dir}${sep}${e.key}.svg`, bake(r.svg, e.colors));
      Object.assign(e, { state: "ready", rel: `${DIR}/${e.key}.svg`, width: r.width, height: r.height });
    } catch (err) { Object.assign(e, { state: "failed", error: String(err?.message ?? err).split("\n")[0] }); }
  }));
  return ready + fresh.length;
}
