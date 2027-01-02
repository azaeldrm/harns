import { DAEMON_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { compressedReader, readerProgram } from "@harns/core/model/chat/session.js";
import claudeCode from "@harns/core/model/harnesses/claude-code.js";
import codex from "@harns/core/model/harnesses/codex.js";
import { codexThread } from "@harns/core/model/harnesses/codex-daemon.js";
import opencode from "@harns/core/model/harnesses/opencode.js";
import pi from "@harns/core/model/harnesses/pi.js";
import hermes from "@harns/core/model/harnesses/hermes.js";
import antigravity from "@harns/core/model/harnesses/antigravity.js";
import type { PROGRAMS } from "@harns/core/model/agents.js";
import { viaDaemon, withImages } from "@harns/core/model/harnesses/routing.js";
import { skillToken } from "@harns/core/model/chat/skills.js";
import { execKept } from "./remote-script";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";

/** How long a send may take to be confirmed before it is reported as unconfirmed. */
export const SEND_TIMEOUT_MS = 45_000;
/** The pause before the second Enter a skill needs in Codex and OpenCode. */
export const ENTER_AGAIN_MS = 400;

/** The adapters the chat uses (models, prompt rules, how images are named). */
export const HARNESSES: Record<string, any> = { "claude-code": claudeCode, codex, pi, opencode, hermes, antigravity } satisfies Record<keyof typeof PROGRAMS, unknown>;

/** How the phone attaches images: it can't paste into a terminal, so a pasting harness gets the plain path. */
export const imageStyleOnPhone = (h: any) => (h?.images === "paste" ? "path" : h?.images ?? "path");

/** The text that reaches the agent: image paths named the harness's way (Claude Code: @path), then the message. */
export function messageFor(program: string, paths: string[], text: string): string {
  const h = HARNESSES[program];
  return withImages(h, paths, text, imageStyleOnPhone(h));
}


/** The daemon-only reader program kept on each machine (common.py, *_daemon.py, main.py). */
export const DAEMON_PROGRAM = readerProgram(compressedReader(DAEMON_ZLIB_B64));

/** Codex with its app-server daemon: the reader sends the message as a new turn (or into the running one). */
async function sendViaDaemon(conn: Conn, thread: string, text: string, images: string[]): Promise<boolean> {
  const req = JSON.stringify({ op: "send", thread, text, images });
  const r = await execKept(conn, "daemon", DAEMON_PROGRAM, ["--app", "codex", "--daemon", req], 20, 45_000);
  const line = decode(r?.stdout).split("\n").find((l) => l.startsWith("DAEMON|"));
  try { return Boolean(line && JSON.parse(decodeURIComponent(line.slice(7))).sent); } catch { return false; }
}

/**
 * A send that failed, by what the composer and the queue do next: blocked (keep the draft), unconfirmed (no answer in
 * time: it may well have gone, the daemon's or typed, and sending it again would send it twice), or send_failed.
 */
function sendError(e: unknown): Error {
  const kind = (e as { kind?: string }).kind;
  const code = kind === "blocked" ? "blocked" : kind === "timeout" ? "unconfirmed" : "send_failed";
  return Object.assign(new Error(kind === "blocked" ? "The agent is waiting on a question" : (e as Error).message), { code });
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
    try {
      if (thread && (await sendViaDaemon(conn, thread, m.text, m.imagePaths))) return "daemon";
    } catch (e) {
      throw sendError(e);
    }
  }
  const text = m.program ? messageFor(m.program, m.imagePaths, m.text) : m.text;
  try {
    // a slow link (a phone on a relayed tailnet path: seconds per round trip) can take well past hc's usual 10 s
    await conn.call("terminal.send", { terminal: m.terminal, text }, SEND_TIMEOUT_MS);
  } catch (e) {
    throw sendError(e);
  }
  // Codex and OpenCode take the first Enter on a skill as choosing it from their list; a second one sends (agent-chat's rule)
  if (h?.skills?.enterTwice && skillToken(m.text, [h.skills.invoke[0]])) {
    await new Promise((r) => setTimeout(r, ENTER_AGAIN_MS));
    await conn.call("terminal.keys", { terminal: m.terminal, keys: ["enter"] }).catch(() => {});
  }
  return "typed";
}
