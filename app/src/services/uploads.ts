import { messageFor } from "./send";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
/** Images over this are shrunk before they're sent (agent-chat's rule). */
export const MAX_IMAGE_BYTES = 250 * 1024;

export type Picked = { name: string; base64: string; bytes: number; isImage: boolean; width?: number; height?: number };

/** How much to scale an image so it lands at or under MAX_IMAGE_BYTES (JPEG at 0.8), by its area. */
export function shrinkPlan(p: { bytes: number; width?: number; height?: number }): { width: number; quality: number } | null {
  if (p.bytes <= MAX_IMAGE_BYTES || !p.width) return null;
  const scale = Math.min(1, Math.sqrt(MAX_IMAGE_BYTES / p.bytes) * 0.9);
  return { width: Math.max(320, Math.round(p.width * scale)), quality: 0.8 };
}

/** Places a file beside the agent's terminal with hc's terminal.put; returns where it landed on that machine. */
export async function upload(conn: Conn, terminal: string, file: Picked): Promise<{ path: string; bytes: number }> {
  return conn.call("terminal.put", { terminal, name: file.name, data: file.base64 }, 60_000);
}

/** The message with the uploaded files named the harness's way. */
export const withAttachments = (program: string | null, paths: string[], text: string) => (program ? messageFor(program, paths, text) : [paths.join(" "), text].filter(Boolean).join(" "));
