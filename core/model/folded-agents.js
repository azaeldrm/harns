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
 * Whether selecting an agent in a folded machine leaves the machine folded: only its own attention row stays visible
 * that way, not a sub-agent (which should unfold the machine as usual).
 * @param {readonly { address?: string, status?: string, state?: string }[]} members
 * @param {string | null | undefined} selected
 * @param {boolean} [sub]
 * @param {boolean} [showFolded]
 * @returns {boolean}
 */
export function keepsFold(members, selected, sub = false, showFolded = true) {
  return Boolean(showFolded) && !sub && typeof selected === "string" && selected.length > 0
    && attentionAgents(members).some((a) => a.address === selected);
}
