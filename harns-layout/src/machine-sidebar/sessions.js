import { shared, terminals } from 'herdr';

/**
 * What agent-chat found of an agent's session (its shared 'herdr-chat.paths', by address and start): { path, hint, cwd
 * }, or null. `all` is terminals() and `paths` that shared value, from a caller that looks up several and reads each once.
 */
export function sessionOf(address, all = terminals(), paths = undefined) {
  const t = all.find(x => x.address === address);
  if (!t) return null;
  const map = paths ?? shared('herdr-chat.paths') ?? {};
  return map[`${address}@${t.created_ms ?? 0}`] ?? map[`${address}:${t.created_ms}`] ?? null;
}

/**
 * The folder an agent works in: its session's, as its log says (a session resumed from another folder), else its
 * pane's. `all` and `paths` are as for sessionOf.
 */
export function agentFolder(a, pane, all, paths = undefined) {
  return sessionOf(a.address, all, paths)?.cwd ?? pane?.cwd ?? null;
}
