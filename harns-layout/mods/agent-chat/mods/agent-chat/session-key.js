/**
 * One key per live session, the same on the desktop and the phone: `machine/address@created`. hc reuses an address once
 * its terminal ends, so anything kept for a session (a queued message, a draft, an attachment, a view) is keyed by when
 * its terminal started too, and never reaches the next program at that address. A local address has no machine part;
 * the desktop's remote addresses already carry theirs (`machine/address`).
 */
export function sessionKey(machine, address, createdMs) {
  return `${machine ? `${machine}/` : ""}${address}@${createdMs ?? 0}`;
}

/** `sessionKey`'s parts back (machine null for a local one), or null for anything else. */
export function parseSessionKey(key) {
  const m = /^(?:([^/@]+)\/)?([^/@]+)@(\d+)$/.exec(String(key ?? ""));
  return m ? { machine: m[1] ?? null, address: m[2], createdMs: Number(m[3]) } : null;
}

/** The session at `address` now, from a machine's terminals (keyed by address), or null when none is there. */
export function liveSessionKey(machine, address, terminals) {
  const t = terminals?.[address];
  return t ? sessionKey(machine, address, t.created_ms) : null;
}
