import { run, shared, setShared, terminals, layout } from "herdr";
import { Kept } from "./kept.js";
import { sessionKey as keyOf } from "./session-key.js";

export { SUPPORTED } from "./harnesses/index.js";
export const ICONS = "mods/agent-chat/icons";

const views = new Kept("views", 200);

/** A session: one program's run in a terminal (an address is reused once its terminal ends), keyed as the phone keys it. */
export function sessionOf(t) {
  return t ? keyOf(null, t.address, t.created) : "";
}

/** The chat's key for an agent: its session and program ("" for none). */
export function chatKey(t) {
  return t ? `${sessionOf(t)}:${t.app}` : "";
}

export function sessionKey(address) {
  const term = terminals().find(x => x.address === address);
  return term ? sessionOf({ address, created: term.created_ms ?? 0 }) : "";
}

/**
 * Whether agents' tabs may show as a chat (herdr-chat.chat: false, as harns's settings set it, keeps them on the
 * terminal).
 */
export function chatOn() {
  return shared("herdr-chat.chat") !== false;
}

/**
 * Which view a session opens on: the one it was left in (herdr-chat.views), else the default new sessions get
 * (herdr-chat.default-view: "terminal", or "chat" unless set). Off for every tab when herdr-chat.chat is false.
 */
export function preferredView(key) {
  if (!chatOn()) return "terminal";
  const seen = views.get(key);
  if (seen === "chat" || seen === "terminal") return seen;
  return shared("herdr-chat.default-view") === "terminal" ? "terminal" : "chat";
}

function remember(key, mode) {
  views.set(key, mode);
}

export function switchTo(mode, key) {
  if (key) remember(key, mode);
  showView(mode);
}

/**
 * Which of the Chat/Terminal stack's children shows ("chat", "terminal"), or null where the layout has no such stack.
 */
export function shownView() {
  const find = (node) => node?.id === "chat-view" ? node : (node?.children ?? []).map(find).find(Boolean);
  const active = find(layout())?.active;
  return active === "terminal-panel" ? "terminal" : active === "chat-panel" ? "chat" : null;
}

/**
 * A switch made outside the chat's own buttons (a key bound to layout.select, the sidebar): kept for the session as
 * theirs, and the mode follows, so switching to Chat focuses the box as the buttons do.
 */
export function adoptView(mode, key) {
  if (key) remember(key, mode);
  setShared("herdr-chat.mode", mode);
  if (mode === "chat") setShared("herdr-chat.visit", Date.now());
}

export function showView(mode) {
  const wasMode = shared("herdr-chat.mode"), wasShown = shownView();
  if (wasMode !== mode) setShared("herdr-chat.mode", mode);
  if (mode === "chat" && (wasMode !== "chat" || wasShown !== "chat")) setShared("herdr-chat.visit", Date.now());
  if (wasShown !== mode) run("layout.select", { stack: "chat-view", child: mode === "terminal" ? "terminal-panel" : "chat-panel" });
}
