import { READER_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { compressedReader, readerProgram } from "@harns/core/model/chat/session.js";
import claudeCode from "@harns/core/model/harnesses/claude-code.js";
import codex from "@harns/core/model/harnesses/codex.js";
import { codexThread } from "@harns/core/model/harnesses/codex-daemon.js";
import opencode from "@harns/core/model/harnesses/opencode.js";
import pi from "@harns/core/model/harnesses/pi.js";
import { viaDaemon, withImages } from "@harns/core/model/harnesses/routing.js";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/** The adapters the chat uses (models, prompt rules, how images are named). */
export const HARNESSES: Record<string, any> = { "claude-code": claudeCode, codex, pi, opencode };

/** How the phone attaches images: it can't paste into a terminal, so a pasting harness gets the plain path. */
export const imageStyleOnPhone = (h: any) => (h?.images === "paste" ? "path" : h?.images ?? "path");

/** The text that reaches the agent: image paths named the harness's way (Claude Code: @path), then the message. */
export function messageFor(program: string, paths: string[], text: string): string {
  const h = HARNESSES[program];
  return withImages(h, paths, text, imageStyleOnPhone(h));
}

const decode = (b64?: string) => { if (!b64) return ""; return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); };

/** Codex with its app-server daemon: the reader sends the message as a new turn (or into the running one). */
async function sendViaDaemon(conn: Conn, thread: string, text: string, images: string[]): Promise<boolean> {
  const req = JSON.stringify({ op: "send", thread, text, images });
  const r = await conn.call("machine.exec", { argv: ["python3", "-c", readerProgram(compressedReader(READER_ZLIB_B64)), "--app", "codex", "--daemon", req], timeout: 20 }, 25_000);
  const line = decode(r?.stdout).split("\n").find((l) => l.startsWith("DAEMON|"));
  try { return Boolean(line && JSON.parse(decodeURIComponent(line.slice(7))).sent); } catch { return false; }
}

export type Outgoing = { program: string | null; terminal: string; status: string; text: string; imagePaths: string[]; sessionPath?: string };

/**
 * Sends a message to an agent (SPEC §5.4): Codex through its daemon when the conversation is open there and the text
 * isn't for the terminal (agent-chat's rules); everything else as plain typing with terminal.send (no caller, so no
 * <hc from> wrapper). Throws { code: "blocked" } when the agent is waiting on a question, so the draft is kept.
 */
export async function send(conn: Conn, m: Outgoing): Promise<"daemon" | "typed"> {
  const h = m.program ? HARNESSES[m.program] : null;
  if (h && viaDaemon(h, m.status, m.text) && m.sessionPath) {
    const thread = codexThread(m.sessionPath);
    if (thread && (await sendViaDaemon(conn, thread, m.text, m.imagePaths))) return "daemon";
  }
  const text = m.program ? messageFor(m.program, m.imagePaths, m.text) : m.text;
  try {
    await conn.call("terminal.send", { terminal: m.terminal, text });
  } catch (e) {
    const kind = (e as { kind?: string }).kind;
    throw Object.assign(new Error(kind === "blocked" ? "The agent is waiting on a question" : (e as Error).message), { code: kind === "blocked" ? "blocked" : "send_failed" });
  }
  return "typed";
}
