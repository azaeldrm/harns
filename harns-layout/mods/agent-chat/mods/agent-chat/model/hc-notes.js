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

/** What a sender is called: its name when hc gave one, else its address ("t3h", "homelab/t6v"). */
export const senderName = (from) => from?.name || from?.address || "another agent";
