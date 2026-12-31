import { readFile } from "fs/promises";
import { appHome } from "herdr";
import { HARNESSES } from "./harnesses/index.js";
import { onWindows } from "./platform.js";

const FIELDS = ["accent", "bubble", "selected", "done"];
const HEX = /^#[0-9a-f]{6}$/i;

/** The optional per-harness colour overrides in herdr-app's home. */
export function looksPath() {
  return onWindows() ? `${appHome()}\\harness-looks.json` : `${appHome()}/harness-looks.json`;
}

/**
 * Reads the text of harness-looks.json into partial looks keyed by harness id. Only known ids and the four look fields
 * are kept, and only as #RRGGBB; anything else falls back to the harness's built-in colours.
 */
export function parseHarnessLooks(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return {}; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const looks = {};
  for (const id of Object.keys(HARNESSES)) {
    const given = raw[id];
    if (!given || typeof given !== "object" || Array.isArray(given)) continue;
    const look = {};
    for (const field of FIELDS)
      if (typeof given[field] === "string" && HEX.test(given[field])) look[field] = given[field].toLowerCase();
    if (Object.keys(look).length) looks[id] = look;
  }
  return looks;
}

let overrides = {}, merged = new Map(), seenText, loaded = false, reading = null;

/** Re-reads harness-looks.json; returns true when the file's text changed since the last read. */
export function refreshHarnessLooks() {
  if (reading) return reading;
  reading = readFile(looksPath(), "utf8").catch(() => "").then(text => {
    if (loaded && text === seenText) return false;
    loaded = true;
    seenText = text;
    overrides = parseHarnessLooks(text);
    merged.clear();
    return true;
  }).finally(() => { reading = null; });
  return reading;
}

/** A harness's look with this computer's override layered over its built-in colours. */
export function lookFor(harness) {
  const id = harness?.id, base = harness?.look;
  if (!id || !base || !overrides[id]) return base;
  const hit = merged.get(id);
  if (hit?.base === base) return hit.look;
  const look = { ...base, ...overrides[id] };
  merged.set(id, { base, look });
  return look;
}
