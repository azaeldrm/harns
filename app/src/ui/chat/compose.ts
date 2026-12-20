import { workingLine } from "@harns/core/model/chat/session.js";

/** What the composer's button does: interrupt a working agent only when there's nothing to send (no text, no file). */
export function composeAction(state: string | undefined, text: string, attachments: number): "interrupt" | "send" {
  return state === "working" && !text.trim() && attachments === 0 ? "interrupt" : "send";
}

/** A failed send puts back what it sent, ahead of anything typed while it was on its way. */
export function restoreAfterFailure(current: string, sent: string): string {
  return current ? `${sent}\n${current}` : sent;
}

/** The working line: the agent's own activity message (its report, else its status message), as the desktop shows it. */
export function activityLine(term: any): string {
  const msg = String(term?.report?.msg ?? term?.status?.msg ?? "").trim();
  return msg ? `${msg}…`.replace(/……$/, "…").replace(/\.\.\.…$/, "…") : "Working…";
}

/** The status line's text for the chat: "Compacting conversation…" while compacting, else what the agent is doing. */
export function chatActivity(
  term: any,
  working: boolean,
  compacting: boolean,
  meta?: { activity?: string; title?: string } | null,
  harness?: { activity?: string } | null,
  messages?: any[] | null,
): string | undefined {
  return workingLine({ reported: term?.report?.msg ?? term?.status?.msg ?? "", meta, messages, harness, working, compacting });
}

/** How long the phone shows a sent message before its log has it: longer than the desktop's minute, for slow links. */
export const PENDING_ON_PHONE_MS = 120_000;

/** Whether a sent text is shown at once (the desktop's rule): not a slash command, not an answer to a question. */
export function shouldShowPending(text: string, status: string): boolean {
  return Boolean(text.trim()) && status !== "blocked" && !text.trim().startsWith("/");
}
