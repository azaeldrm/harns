/** Shared state key for Settings → Sidebar's switch keeping attention agents visible under folded machines. */
export const FOLDED_AGENTS = "harness.folded-agents";

/** Whether a folded machine keeps its waiting and unseen done agents in view; on unless turned off. */
export const showFoldedAgents = value => value !== false;
