const valid = n => typeof n === 'number' && Number.isFinite(n);
const windowOf = (used, resetsAt) => valid(used) ? { used: Math.max(0, Math.min(100, used)), resetsAt: valid(resetsAt) ? resetsAt : null } : null;

/**
 * One service's reading from the probe: its two windows, or `{ error }`; with `also` where the account has separate
 * limits for other models (Antigravity's for Claude and GPT), each with its name and windows.
 */
export function fromProbe(part) {
  if (!part || typeof part !== 'object') return { error: 'No answer' };
  if (typeof part.error === 'string') return { error: part.error };
  const five = windowOf(part.fiveHour?.used, part.fiveHour?.resetsAt);
  const week = windowOf(part.sevenDay?.used, part.sevenDay?.resetsAt);
  if (!five && !week) return { error: 'No limits reported' };
  const also = [part.also ?? []].flat().filter(g => g?.name).map(g => ({ name: String(g.name),
    fiveHour: windowOf(g.fiveHour?.used, g.fiveHour?.resetsAt), sevenDay: windowOf(g.sevenDay?.used, g.sevenDay?.resetsAt) }));
  return { fiveHour: five, sevenDay: week, ...(also.length ? { also } : {}) };
}

const TELLING = ['Not installed', 'No limits reported', 'Signed out', 'No answer'];

/**
 * Of two machines' failed readings of a service, the one to go by: a machine that has it but didn't answer counts over
 * one that's signed out, and either over one without it, so a machine that's away never passes for "not installed".
 */
export function tellingError(a, b) {
  if (!a || !b) return a ?? b;
  return TELLING.indexOf(b.error) > TELLING.indexOf(a.error) ? b : a;
}

/** The services an agent's ended turn spends: Claude Code, Codex, Antigravity and OpenCode their own; Pi and others either of the first two. */
export function servicesOf(app) {
  if (app === 'claude-code') return ['Claude'];
  if (app === 'codex') return ['Codex'];
  if (app === 'antigravity') return ['Antigravity'];
  if (app === 'opencode') return ['OpenCode'];
  return ['Claude', 'Codex'];
}

/** A window as the bar shows it at `now` (epoch seconds): past its reset, nothing is used yet. */
export function current(window, now = Date.now() / 1000) {
  if (!window) return null;
  return window.resetsAt != null && window.resetsAt <= now ? { used: 0, resetsAt: null } : window;
}
