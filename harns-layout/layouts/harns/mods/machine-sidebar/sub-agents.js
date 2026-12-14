import { PROGRAMS } from "./agents.js";

/** Whether the chat can show terminal `t` (as herdr's terminals() has it): an agent harns reads the sessions of. */
export const readable = t => Boolean(PROGRAMS[t?.report?.app ?? t?.program?.key]);

/** The live terminals under `address`, depth first, as the sidebar lists them. */
function under(all, address) {
  return all.filter(t => t.parent === address && t.state === "live").flatMap(t => [t, ...under(all, t.address)]);
}

/**
 * An agent and the sub-agents the chat can show in its place, in the sidebar's order, by address. `listed` are the
 * agents with a pane of their own: those are agents to go to, not ones to show in another's pane.
 */
export function family(all, address, listed) {
  return [address, ...under(all, address).filter(t => readable(t) && !listed.has(t.address)).map(t => t.address)];
}

/** The one after (`dir` 1) or before (-1) `shown` in a family, coming round at its ends. */
export function stepIn(members, shown, dir) {
  const at = Math.max(0, members.indexOf(shown));
  return members[(at + dir + members.length) % members.length];
}

/** The closest agent above sub-agent `address` that has a pane (one of `listed`), or null. */
export function parentIn(all, address, listed) {
  const seen = new Set();
  for (let t = all.find(x => x.address === address); t?.parent && !seen.has(t.address); t = all.find(x => x.address === t.parent)) {
    if (listed.has(t.parent)) return t.parent;
    seen.add(t.address);
  }
  return null;
}
