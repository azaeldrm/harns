/**
 * The agents a folded machine keeps in view: those waiting on the person (`blocked`) and those finished but not yet
 * seen (`done`). Once checked or answered they become idle, working or gone, so they drop out on their own.
 */
export function attentionAgents(members) {
  return members.filter(a => a.status === "blocked" || a.status === "done");
}

/**
 * Whether selecting an agent in a folded machine leaves the machine folded: only its own attention row stays visible
 * that way, not a sub-agent (which should unfold its parent's row as usual).
 */
export function keepsFold(members, selected, sub = false, showFolded = true) {
  return Boolean(showFolded) && !sub && attentionAgents(members).some(a => a.address === selected);
}
