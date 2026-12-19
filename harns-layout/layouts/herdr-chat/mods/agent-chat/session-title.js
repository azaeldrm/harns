import { folderName } from "./paths.js";
import { harnessesCalled } from "./harnesses/titles.js";

/**
 * A title without the spinner or status glyphs an agent puts before it: whatever leads it that isn't a letter, digit,
 * opening bracket or quote, so a title that starts "(Skill)" or "[WIP]" keeps it.
 */
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}"'`]+/u, "").trim();

/** What a harness puts between its own name and the conversation's, or between that and the folder. */
const SEPARATORS = [" - ", " \u2014 ", " \u2013 ", " \u00b7 ", " \u2022 ", " . ", " | ", ": "];

/**
 * Lowercased names the agent itself goes by in terminal titles: its program's name and key, its app, and the names its
 * harness lists (harnesses/titles.js), each also with " CLI"; longest first so "Antigravity CLI" beats "Antigravity".
 */
function selfNames(pane, harnesses) {
  const bases = [pane?.program?.name, pane?.program?.key, pane?.app, ...harnesses.flatMap(h => h.title?.names ?? [])].filter(Boolean);
  const seen = new Set();
  for (const b of bases) {
    const low = String(b).toLowerCase();
    seen.add(low);
    if (!low.endsWith(" cli")) seen.add(`${low} cli`);
  }
  return [...seen].sort((a, b) => b.length - a.length);
}

/**
 * The name an agent gives its conversation, read from the terminal title it sets (`Claude Code - fix the login`,
 * `Antigravity CLI · fix the login`, `OC | fix the login`), without the agent's own name or the folder around it;
 * "" when the title says nothing beyond the agent, a path or a prompt. `pane` is an entry of herdr's panes() or
 * agents().
 */
export function sessionTitle(pane) {
  const live = clean(pane?.title);
  const harnesses = harnessesCalled(pane?.app, pane?.program?.key);
  const names = selfNames(pane, harnesses);
  let session = live;
  for (const name of names) {
    const start = session.toLowerCase();
    const separator = SEPARATORS.find(s => start.startsWith(`${name}${s}`));
    if (separator) { session = clean(session.slice(name.length + separator.length)); break; }
  }
  const folder = folderName(pane?.cwd);
  const suffix = folder && SEPARATORS.find(s => session.endsWith(`${s}${folder}`));
  if (suffix) session = session.slice(0, -(suffix.length + folder.length)).trim();
  else {
    const tail = harnesses.map(h => h.title?.tail).find(t => t && session.includes(t));
    if (tail) session = session.slice(0, session.lastIndexOf(tail)).trim();
  }
  const telling = session && !names.includes(session.toLowerCase()) && !/^\S*[\\/]\S*$/.test(session) && !session.includes("@") && session !== folder;
  return telling ? session : "";
}

/**
 * What to call an agent's session: what its terminal title says (sessionTitle), else the title its harness keeps with
 * the conversation (`logged`, the reader's meta.title: agy sets no terminal title), else the name its terminal was
 * given; "" when none says anything.
 */
export function nameOfSession(pane, { logged, name } = {}) {
  return sessionTitle(pane) || clean(logged) || clean(name);
}

/**
 * What to call a sub-agent's session, on the phone and the desktop alike: what its terminal title says, else the name
 * whoever started it gave its terminal, else the title its harness keeps with the conversation.
 */
export function nameOfSub(pane, { logged, name } = {}) {
  return sessionTitle(pane) || clean(name) || clean(logged);
}
