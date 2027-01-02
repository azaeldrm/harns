/** Desktop shared state key for Settings → Sidebar's switch keeping attention agents visible under folded machines. */
export const FOLDED_AGENTS = "harness.folded-agents";

/**
 * Whether a folded machine keeps its waiting and unseen done agents in view; on unless turned off.
 * @param {unknown} value
 * @returns {boolean}
 */
export const showFoldedAgents = (value) => value !== false;

/**
 * The agents a folded machine keeps in view: those waiting on the person (`blocked`) and those finished but not yet
 * seen (`done`). Accepts desktop sidebar entries (`status`) and core agent views (`state`). Once checked or answered
 * they become idle, working or gone, so they drop out on their own.
 * @template {{ address?: string, status?: string, state?: string }} T
 * @param {readonly T[]} members
 * @returns {T[]}
 */
export function attentionAgents(members) {
  return members.filter((a) => {
    const s = a?.status ?? a?.state;
    return s === "blocked" || s === "done";
  });
}

/**
 * The agents a folded group keeps in view: those needing attention (`attentionAgents`, while `showFolded` is on) plus
 * the currently selected agent (or parent of a selected sub-agent) while it is focused, in list order without
 * duplicates. Moving away from an idle or working agent drops it out again.
 * @template {{ address?: string, status?: string, state?: string }} T
 * @param {readonly T[]} members
 * @param {string | null | undefined} [selected]
 * @param {boolean} [showFolded]
 * @returns {T[]}
 */
export function foldedMembers(members, selected = null, showFolded = true) {
  const active = typeof selected === "string" && selected.length > 0 ? selected : null;
  return members.filter((a) => {
    if (active && a?.address === active) return true;
    if (!showFolded) return false;
    const s = a?.status ?? a?.state;
    return s === "blocked" || s === "done";
  });
}
