// What hc types into an agent, told apart from what the person typed: a message another agent sent with `hc send`
// (`<hc from="t8q sdk57-impl">…</hc>`) and hc's own notices about terminals the agent started (`<hc>t1pm exited (signal
// 1). Read: hc read t1pm</hc>`). Both clients draw them their own way: a notice as a quiet line, a sent message as a
// bubble that names its sender.

/** `<hc from="…">text</hc>` as { from: { address, name, machine }, text }; null for anything else. */
export function hcFrom(body) {
  const m = /^\s*<hc from="([^"]*)"[^>]*>([\s\S]*?)<\/hc>\s*$/.exec(String(body ?? ""));
  if (!m) return null;
  const [where, ...name] = m[1].trim().split(/\s+/);
  const slash = where.lastIndexOf("/");
  return {
    from: { address: where, machine: slash > 0 ? where.slice(0, slash) : null, name: name.join(" ") || null },
    text: m[2],
  };
}

/**
 * `<hc>…</hc>` (hc's notice) as { text, terminal }: what happened, without hc's "Read: hc read t1pm" pointer, and the
 * terminal it's about (the first word, when it's an address); null for anything else.
 */
export function hcNotice(body) {
  const m = /^\s*<hc>([\s\S]*?)<\/hc>\s*$/.exec(String(body ?? ""));
  if (!m) return null;
  // what happened, on its first line: hc may add the terminal's last lines and always a "Read: hc read t1px" pointer
  const text = m[1].trim().replace(/\.?\s*(?:Read|See):\s*hc read \S+\s*$/i, "").replace(/\.?\s*Last lines:[\s\S]*$/i, "")
    .split("\n")[0].replace(/…$/, "").trim();
  const first = /^(\S+)/.exec(text)?.[1] ?? "";
  return { text, terminal: /^(?:[\w.-]+\/)?t[0-9a-z]+$/.test(first) ? first : null };
}

/**
 * What a sender is called, for the person, who never deals in terminal ids: the session's title as the tree shows it,
 * from `titleOf(address)` (each client knows its sessions' titles; null when the session is gone); else the name hc
 * gave it; else "another agent". A bare address is on the chat's machine (`host`); the lookup is tried with the
 * address as sent, then bare or `host/…`.
 * @param {{ address: string, name?: string | null, machine?: string | null } | null} from
 * @param {(address: string) => string | null} [titleOf]
 * @param {string | null} [host]
 */
export function senderName(from, titleOf = () => null, host = null) {
  if (!from) return "another agent";
  const bare = from.address.split("/").pop();
  const machine = from.machine ?? host;
  const tries = [from.address, machine ? `${machine}/${bare}` : bare];
  for (const a of tries) { const title = titleOf(a); if (title) return title; }
  return from.name || "another agent";
}
