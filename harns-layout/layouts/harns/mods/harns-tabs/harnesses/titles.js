/**
 * How each harness titles its terminal, for session-title.js: a harness's `title.names` are the names it calls itself
 * there besides its id (each also with " CLI" after it), and `title.tail` is the separator after which it puts
 * something other than the conversation's name (Codex's `fix the login | <folder>`), cut off at its last occurrence.
 * Shipped with every mod that names sessions (scripts/package.py MOD_CORE), not only the chat.
 */
import claudeCode from "./claude-code.js";
import codex from "./codex.js";
import pi from "./pi.js";
import opencode from "./opencode.js";
import hermes from "./hermes.js";
import antigravity from "./antigravity.js";
import perplexity from "./perplexity.js";

export const TITLED = [claudeCode, codex, pi, opencode, hermes, antigravity, perplexity];

/**
 * The harnesses an agent's app or program keys name (`claude-code`, hc's program key `claude`, the process `agy`), by
 * id or by a name the harness calls itself, case ignored; none for another program.
 */
export function harnessesCalled(...keys) {
  const wanted = new Set(keys.filter(Boolean).map(k => String(k).toLowerCase()));
  return TITLED.filter(h => [h.id, ...(h.title?.names ?? [])].some(n => wanted.has(n.toLowerCase())));
}
