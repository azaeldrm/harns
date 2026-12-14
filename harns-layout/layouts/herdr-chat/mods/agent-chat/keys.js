import { appHome, shared, run } from "herdr";
import { readFile } from "fs/promises";
import { onWindows } from "./platform.js";

const CONTEXT = "HerdrChatReply > Input";
export const LAYOUT_KEYS = {
  "alt-shift-up": "herdr_chat::PassAltShiftUp", "alt-shift-down": "herdr_chat::PassAltShiftDown",
  "ctrl-alt-up": "herdr_chat::PassCtrlAltUp", "ctrl-alt-down": "herdr_chat::PassCtrlAltDown",
};
/** The keys that scroll the chat until they're let go; where Fn makes the page ones, it may be let go first. */
export const GLIDE_KEYS = ["up", "down", "pageup", "pagedown"];
/** The chat's scrolling keys, wherever the keyboard is in it: its boxes' text inputs would otherwise take them. */
const SCROLL_KEYS = ["HerdrChat", "HerdrChat > Input", CONTEXT].flatMap(context => [
  { keystroke: "pageup", action: "herdr_chat::PageUp", context },
  { keystroke: "pagedown", action: "herdr_chat::PageDown", context },
  { keystroke: "ctrl-up", action: "herdr_chat::GlideUp", context },
  { keystroke: "ctrl-down", action: "herdr_chat::GlideDown", context },
]);
const COMPOSER_KEYS = [
  { keystroke: "up", action: "herdr_chat::LineUp" },
  { keystroke: "down", action: "herdr_chat::LineDown" },
  { keystroke: "alt-enter", action: "herdr_chat::Queue" },
  { keystroke: "escape", action: "herdr_chat::Stop" },
  ...Object.entries(LAYOUT_KEYS).map(([keystroke, action]) => ({ keystroke, action })),
].map(key => ({ ...key, context: CONTEXT })).concat(SCROLL_KEYS);

/**
 * When the keys are bound again after the chat starts and after keys.json changes, in ms. Herdr drops every mod's keys as
 * it takes in a changed keys.json, at a moment it doesn't tell: an install, which changes both, would leave the chat
 * without them if they were bound once.
 */
const BIND_AGAIN = [0, 1000, 3000, 8000];

let keymap = {}, keymapText = null, readAt = 0;
let dueBinds = BIND_AGAIN.map(ms => Date.now() + ms);

/** Reads keys.json into the keymap; when its text changed since the last read, the keys are due to be bound again. */
async function readKeymap() {
  readAt = Date.now();
  let text;
  try { text = await readFile(onWindows() ? `${appHome()}\\keys.json` : `${appHome()}/keys.json`, "utf8"); }
  catch { text = ""; }
  if (keymapText !== null && text !== keymapText) dueBinds = BIND_AGAIN.map(ms => Date.now() + ms);
  keymapText = text;
  try { keymap = JSON.parse(text) ?? {}; } catch { keymap = {}; }
}
readKeymap();

/** Binds the composer's keys when they're due (BIND_AGAIN), from any view with a box, so one closing ends nothing. */
export function bindComposerKeys(cx) {
  const bind = cx => {
    const now = Date.now();
    if (dueBinds.some(at => at <= now)) { dueBinds = dueBinds.filter(at => at > now); cx.bind_keys(COMPOSER_KEYS); }
  };
  bind(cx);
  cx.timer.every(500, cx => { bind(cx); if (Date.now() - readAt >= 1000) readKeymap(); });
}

/** What keys.json binds this chord to for the shown layout, else globally. */
function bound(keystroke) {
  return keymap[`layout:${shared("layout")}`]?.[keystroke] ?? keymap.global?.[keystroke];
}

/** Runs keys.json's binding for a layout key the composer's text input would otherwise take; true when it ran one. */
export function passKey(keystroke) {
  if (!(keystroke in LAYOUT_KEYS)) return false;
  const action = bound(keystroke);
  if (typeof action === "string" && !action.includes(":") && action !== "terminal") { run(action); return true; }
  if (action && typeof action === "object" && action.command) { run(action.command, action.args ?? {}); return true; }
  return false;
}
