/** The pane a tab is named and placed by, of `open` (panes()): its agent's, else the focused one, else its first. */
export function lead(tab, open) {
  const mine = open.filter(p => p.tab === tab.id && p.terminal);
  return mine.find(p => p.program?.agent) ?? mine.find(p => p.focused) ?? mine[0];
}

/**
 * What one render looks its agents up in, from panes() and spaces() read once: each read hands over the whole list again,
 * so reading them for every agent made a render's time grow with the square of the agents, past herdr's 50 ms limit.
 * `tab` is an agent's tab, `lead` a tab's leading pane (null without one) and `branch` an agent's git branch.
 */
export function lookups(open, places) {
  const leads = new Map();
  const byPane = new Map(open.map(p => [p.pane, p])), bySpace = new Map(places.map(s => [s.id, s]));
  const tabs = new Map(places.flatMap(s => s.tabs).map(tab => [tab.id, tab]));
  return {
    tab: a => tabs.get(a.tab),
    lead: tab => {
      if (!tab) return null;
      if (!leads.has(tab.id)) leads.set(tab.id, lead(tab, open) ?? null);
      return leads.get(tab.id);
    },
    branch: a => byPane.get(a.pane)?.branch ?? bySpace.get(a.space)?.branch ?? null,
  };
}
