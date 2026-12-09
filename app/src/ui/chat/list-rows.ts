import { keyRows } from "@harns/core/model/chat/transcript.js";

/** How far from the newest message (px) the conversation counts as scrolled up: from there, what's on screen stays put. */
export const AWAY_PX = 24;

/**
 * The conversation's rows for the list, oldest first, each with its `key` (which digests its content: what Row redraws
 * by) and an `id` that stays the same while the row grows. The list keys its cells by `id`: a run of steps that gets one
 * more, or a turn's numbers going up, is redrawn where it is, not taken out and put back (which moves the conversation
 * and closes an opened run).
 */
export function listRows(rows: any[]): any[] {
  const seen: Record<string, number> = {};
  const counted = (base: string) => `${base}-${(seen[base] = (seen[base] ?? 0) + 1)}`;
  return keyRows(rows.map((r) => ({ ...r }))).map((r: any) => {
    const first = r.calls?.[0];
    r.id = r.kind === "tools" ? counted(`tools-${first?.k}-${first?.t ?? ""}-${first?.d ?? ""}`)
      : r.kind === "stats" ? counted("stats")
      : r.key.replace(/-g$/, "");
    return r;
  });
}

/** The messages without the numbers of the turn still being written, as the desktop: the working line is in their place. */
export function withoutLiveStats(messages: any[], writing: boolean): any[] {
  return writing && messages.at(-1)?.kind === "stats" ? messages.slice(0, -1) : messages;
}
