/**
 * Debug builds: the last 60 decisions of the background watcher and the notifier, shown on Diagnostics so a cloud flow
 * can read why something didn't happen. Calls are guarded at the call site with the written-out dev check, so release
 * builds drop them.
 */
const lines: string[] = [];
export function trace(s: string) {
  const d = new Date();
  lines.push(`${d.toISOString().slice(11, 19)} ${s}`);
  if (lines.length > 60) lines.shift();
}
export const traced = () => [...lines];
