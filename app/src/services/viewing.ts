/**
 * The conversation on screen ("<machine>/<address>"), or null: the agent screen sets it while it's in front. An agent's
 * notifications are posted whenever the person isn't looking at its conversation, the app open or not.
 */
let current: string | null = null;
const listeners = new Set<(key: string | null) => void>();

export const viewing = {
  get: () => current,
  set(key: string | null) {
    if (current === key) return;
    current = key;
    for (const l of listeners) l(key);
  },
  /** Told when the conversation on screen changes. */
  subscribe(l: (key: string | null) => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
