/**
 * An agent's context use, read the same way by the desktop's sidebar and chat and by the phone: which relay snapshots
 * count, and how the share reads in words and as the health bar. Pure: callers pass the terminals and the setting.
 */
import { rangeColor } from "./tones.js";

/**
 * The snapshots that belong to live terminals, by address (`host/id`, or `id` for this computer): one older than its
 * terminal's start is a previous program's in a reused address, and is left out. `values`: id → { percent, updatedAt }.
 */
export function freshContext(values, terminals, host = null) {
  const out = {};
  for (const [id, snapshot] of Object.entries(values ?? {})) {
    const address = host ? `${host}/${id}` : id;
    const terminal = terminals.find((t) => t.address === address && (t.state ?? "live") === "live");
    if (!terminal || snapshot.updatedAt * 1000 < (terminal.created_ms ?? 0)) continue;
    if (Number.isFinite(snapshot.percent)) out[address] = snapshot;
  }
  return out;
}

/** The context as words, the same way everywhere: "62% left" with the health bar (`health`), "38% used" without. */
export const contextText = (used, health = false) => (health ? `${Math.round(Math.max(0, 100 - used))}% left` : `${Math.round(used)}% used`);

/**
 * The health bar for `used` (percent of the window in use): the share left it fills, coloured along the theme's range
 * by how much is used (tones.js), calm while plenty is left, urgent near the end. Null without the health bar.
 */
export function healthFill(t, used, health = true) {
  if (!health) return null;
  return { share: Math.max(0, 100 - used), color: rangeColor(t, used / 100) };
}
