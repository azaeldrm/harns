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
