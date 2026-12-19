/**
 * Keeps the sidebar's Past sessions work from being done again when nothing it reads has changed. Herdr hands over a
 * fresh copy of terminals() and of each shared value on every read, so nothing can be told unchanged by identity: each
 * input is reduced to a signature of only the fields the work reads, and the work runs again only when one differs.
 */

/** How often, in ms, noteLinks runs even when no terminal changed, so links past their age still go. */
export const NOTE_EVERY = 60000;

/** The live terminals as noteLinks reads them: each one's address, start, folder, parent, names and harness. */
export function linkTerms(terms) {
  return JSON.stringify((terms ?? []).filter(t => t.state === "live")
    .map(t => [t.address, t.created_ms, t.cwd, t.parent, t.name, t.labels?.["harns.title"], t.program?.key]));
}

/** The kept sessions as matchLinks reads them: each machine's sessions by log, start, folder and harness. */
export function keptPlaces(kept) {
  return JSON.stringify(Object.entries(kept ?? {}).map(([key, entry]) => [key, (entry?.items ?? []).map(s => [s.path, s.start, s.cwd, s.a])]));
}

/** The session logs the chat found (`herdr-chat.paths`), by terminal key, as matchLinks reads them. */
export function knownPaths(known) {
  return JSON.stringify(Object.entries(known ?? {}).map(([key, found]) => [key, found?.path]));
}

/** The live terminals as pastRows reads them: each one's address, start, title and names. */
export function rowTerms(terms) {
  return JSON.stringify((terms ?? []).filter(t => t.state === "live")
    .map(t => [t.address, t.created_ms, t.title, t.name, t.labels?.["harns.title"]]));
}

/** A set of strings as one string, the same whatever order they were added in. */
export const setKey = set => [...set].sort().join("\n");

/**
 * `memo` when it was worked out from the same `keys` (each the same value or the same object), else a new memo of
 * `compute()` for them. The value is `memo.value`.
 */
export function keep(memo, keys, compute) {
  if (memo && memo.keys.length === keys.length && memo.keys.every((k, i) => k === keys[i])) return memo;
  return { keys, value: compute() };
}

/**
 * A function that does what noteLinks then matchLinks (past-sessions.js, passed in) do to the links kept for Past
 * sessions, returning the new links or null when nothing changed, as each of them does. It runs noteLinks only when the
 * links, the live terminals (linkTerms) or NOTE_EVERY's time have moved on, and matchLinks only when the links, the kept
 * sessions (keptPlaces) or the chat's logs (knownPaths) have: on the same input each finds nothing more to do, since
 * neither undoes what it did the time before.
 */
export function pastLinker(noteLinks, matchLinks, every = NOTE_EVERY) {
  let seen = null;
  return (links, terms, kept, known, now) => {
    const termKey = linkTerms(terms);
    const keptKey = seen && kept === seen.kept ? seen.keptKey : keptPlaces(kept);
    const knownKey = knownPaths(known);
    let next = links, notedAt = seen?.notedAt ?? now;
    if (!seen || links !== seen.links || termKey !== seen.termKey || now - seen.notedAt >= every) {
      next = noteLinks(next, terms, now) ?? next;
      notedAt = now;
    }
    if (!seen || next !== seen.links || keptKey !== seen.keptKey || knownKey !== seen.knownKey) next = matchLinks(next, kept, known) ?? next;
    seen = { links: next, termKey, kept, keptKey, knownKey, notedAt };
    return next === links ? null : next;
  };
}
