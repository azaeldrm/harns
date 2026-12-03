import { keysFor, parsePrompt, previewKey } from "@harns/core/model/chat/prompts.js";
import { HARNESSES } from "./send";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/** The question an agent's screen shows now, parsed the way its harness draws it (null when none). */
export async function readPrompt(conn: Conn, terminal: string, program: string | null): Promise<any> {
  const screen = (await conn.call("terminal.read", { terminal, lines: 0 }))?.text ?? "";
  return parsePrompt(program ? HARNESSES[program] : null, screen);
}

/** The words an option's label starts with to mean Yes or No: Claude Code's "Yes, and…", Hermes's "Allow once" and "Deny". */
const MEANS = { yes: /^(yes|allow|approve)\b/i, no: /^(no|deny|reject)\b/i };

/** Which option is Yes or No in a prompt (the first whose label starts with it), or null. */
export function yesNoIndex(prompt: any, which: "yes" | "no"): number | null {
  const i = (prompt?.options ?? []).findIndex((o: any) => MEANS[which].test(String(o.label ?? "").trim()));
  return i < 0 ? null : i;
}

/**
 * Answers the question on the agent's screen (the in-app card and the notification's Yes/No share this): re-reads the
 * screen and presses the keys for the chosen option only if it still shows the question that was offered (`expect`,
 * its previewKey), so a stale tap never presses into something else.
 *
 * Known limit: the re-read and the key press are two hc calls. hc has no conditional send, so another client (the
 * desktop, a second phone) answering in the instant between them can't be excluded; the window is one round trip.
 */
export async function answer(conn: Conn, terminal: string, program: string | null, expect: string, choose: (prompt: any) => number | null): Promise<"answered" | "changed"> {
  const now = await readPrompt(conn, terminal, program);
  if (!now || previewKey(now) !== expect) return "changed";
  const i = choose(now);
  if (i == null) return "changed";
  await conn.call("terminal.keys", { terminal, keys: keysFor(program ? HARNESSES[program] : null, now, i) });
  return "answered";
}

export { previewKey };
