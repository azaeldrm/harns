/**
 * The message just sent from a chat, shown at once as the person's message until the session's log has it: the desktop
 * (agent-chat) and the phone draw it the same way. Pure: the caller keeps the pending record and passes the messages.
 */

/** How long a sent message is shown before the log has it (then it's assumed lost in the log's view and dropped). */
export const PENDING_MS = 60_000;

/** The person's latest message in `messages` (their own, not one another agent sent), or null. */
export function lastUserMessage(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.kind === "message" && m.role === "user" && !m.from) return m;
  }
  return null;
}

/** A pending record for `text` sent now: `after` is the person's last message the log had at sending. */
export function startPending(messages, text, extra = {}, now = Date.now()) {
  return { text, after: lastUserMessage(messages), at: now, ...extra };
}

/**
 * The messages with the pending one at the end, as the person's message marked `pending` (its `state` too), until the
 * log has a newer message of theirs than at sending, or `maxMs` passes. `done`: drop the record.
 */
export function withPending(messages, p, now = Date.now(), maxMs = PENDING_MS) {
  if (!p) return { rows: messages, done: false };
  if (lastUserMessage(messages) !== p.after || now - p.at > maxMs) return { rows: messages, done: true };
  const row = { kind: "message", role: "user", phase: "", text: p.text, pending: true, state: p.state ?? "sending" };
  if (p.images?.length) row.images = p.images;
  return { rows: [...messages, row], done: false };
}
