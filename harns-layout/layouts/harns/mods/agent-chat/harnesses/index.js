import { onWindows } from "../platform.js";
import claudeCode from "./claude-code.js";
import codex from "./codex.js";
import pi from "./pi.js";
import opencode from "./opencode.js";
import hermes from "./hermes.js";
import antigravity from "./antigravity.js";
import perplexity from "./perplexity.js";
import { mention, viaDaemon as viaDaemonShared, withImages as withImagesShared } from "./routing.js";

export const HARNESSES = Object.fromEntries([claudeCode, codex, pi, opencode, hermes, antigravity, perplexity].map(h => [h.id, h]));
export const SUPPORTED = Object.fromEntries(Object.values(HARNESSES).map(h => [h.id, h.label]));

/** The adapter for an agent's app, or null when the chat doesn't support it. */
export function harnessFor(app) {
  return HARNESSES[app] ?? null;
}

/** herdr's program keys (knownAgents) that aren't the id the agent reports. */
const PROGRAMS = { claude: claudeCode };

/** The adapter for an agent that can be started (a knownAgents() entry's `key`), or null when there's none. */
export function harnessToStart(key) {
  return PROGRAMS[key] ?? HARNESSES[key] ?? null;
}

/**
 * A harness as its skill menu sees it before it runs, offering only what works in a first message: its own commands
 * where it runs them from its command line (`first.builtin`), and no commands at all where it takes them as plain text
 * (`first.commands: false`).
 */
export function beforeStart(h) {
  const commands = h.first?.commands === false || !h.commands ? undefined : { ...h.commands, builtin: h.first?.builtin ? h.commands.builtin : [] };
  return { ...h, commands };
}

/** The supported harnesses' names as one phrase: "A, B or C". */
export function supportedNames() {
  const names = Object.values(HARNESSES).map(h => h.label);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names.join("");
}

/** How this harness gets images here: pasting needs a pty, so on Windows a pasting harness gets the plain path. */
export function imageStyle(h) {
  const style = h?.images ?? "path";
  return style === "paste" && onWindows() ? "path" : style;
}

/** Whether the chat and this harness's own box keep one draft (input-box.py needs a pty: not on Windows). */
export function canMirror(h) {
  return Boolean(h?.mirror) && !onWindows();
}

/**
 * Whether a message goes through the harness's daemon rather than typed into its terminal (shared with the phone, in
 * the monorepo's core/model/harnesses/routing.js).
 */
export const viaDaemon = viaDaemonShared;

/** The message as sent: images named the harness's way ahead of the text, the way this computer gets them there. */
export function withImages(h, paths, text) {
  return withImagesShared(h, paths, text, imageStyle(h));
}

/** The chat's draft as the harness's own box shows it. */
export function draftPastes(h, paths, text) {
  if (h.images === "paste") return { pastes: [...paths, text], pasted: text };
  const refs = paths.map(p => h.images === "mention" ? mention(p) : p);
  const pasted = [refs.join(" "), text].filter(Boolean).join(" ");
  return { pastes: [pasted], pasted };
}

/** What the text became in the box, the images left out (pasted images show as placeholders). */
export function textOfBox(h, box) {
  return h.images === "paste" ? box.replace(/\[Image #\d+\]\s?/g, "").trim() : box;
}

/** The harness's box read back into the chat's draft. */
export function readBack(h, box, m) {
  let s = box;
  if (m && m.textBox && m.textBox !== m.pasted && s.includes(m.textBox)) s = s.replace(m.textBox, m.pasted);
  const kept = [];
  let foreign = false;
  const ours = i => (m && i >= 0 && i < m.images.length ? m.images[i] : null);
  if (h.images === "paste") {
    s = s.replace(/\[Image #(\d+)\]\s?/g, (all, k) => { const a = ours(Number(k) - 1); if (a) { kept.push(a); return ""; } foreign = true; return all; });
  } else if (h.images === "mention") {
    s = s.replace(/@"([^"]+)"\s?|@(\S+)\s?/g, (all, quoted, bare) => { const a = ours(m ? m.paths.indexOf(quoted ?? bare) : -1); if (a) { kept.push(a); return ""; } return all; });
    if (/\[Image #\d+\]/.test(s)) foreign = true;
  } else if (m) {
    m.paths.forEach((path, i) => { if (s.includes(path)) { kept.push(m.images[i]); s = s.replace(path, "").replace(/^\s+/, ""); } });
  }
  return { text: s.replace(/^\s+/, ""), kept, foreign };
}
