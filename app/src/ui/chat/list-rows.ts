import { keyRows, withCopyRows } from "@harns/core/model/chat/transcript.js";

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
      : r.kind === "copy" ? counted("reply")
      : r.key.replace(/-g$/, "");
    return r;
  });
}

/**
 * The messages with the line under each of the agent's replies, as the desktop (core's withCopyRows): a reply is what
 * came between the person's messages, and its line holds its text to copy and the turn's numbers. The one still being
 * written has none yet: the working line is in its place. The person's own messages get none (a long press selects
 * them).
 */
export function replyRows(messages: any[], writing: boolean): any[] {
  return withCopyRows(messages, writing).filter((r: any) => !r.prompt);
}
