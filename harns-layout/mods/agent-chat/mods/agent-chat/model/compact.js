/**
 * Compaction state and copy, shared by the desktop (agent-chat) and the phone: which slash commands compact a
 * harness's conversation, how a finished compaction reads in the chat, tracking one in flight until the log records
 * it, and spotting a live compaction message on the terminal's screen.
 */
import { tokens } from "./runs-with.js";

/** How long a compaction started from chat shows as in progress before giving up (large contexts can take a minute or two). */
export const COMPACT_MS = 180_000;

/** The status line text shown while a compaction is in flight. */
export const COMPACTING_TEXT = "Compacting conversation…";

/**
 * Whether `text` is the command that compacts `harness`'s conversation (from `harness.compact`: `{ command, exclude }`,
 * or `/compact` and `/compress` without `--preview` when no harness adapter is given).
 * @param {string} text
 * @param {{ compact?: { command: string, exclude?: string[] } } | null} [harness]
 */
export function isCompactCommand(text, harness = null) {
  const s = String(text ?? "").trim();
  if (!s.startsWith("/")) return false;
  const parts = s.split(/\s+/);
  const head = parts[0].toLowerCase();
  const args = parts.slice(1).map(a => a.toLowerCase());
  const spec = harness?.compact;
  if (spec?.command) {
    if (head !== spec.command.toLowerCase()) return false;
    return !(spec.exclude ?? []).some(flag => args.includes(flag.toLowerCase()));
  }
  if (harness) return false;
  if (head === "/compact") return true;
  return head === "/compress" && !args.includes("--preview");
}

/** A completed compaction as one line in the chat: "Conversation compacted · 131k → 15k", or plain when counts aren't logged. */
export function compactText(e) {
  const base = e?.trigger === "auto" ? "Auto-compacted conversation" : "Conversation compacted";
  const pre = Number(e?.pre) || 0, post = Number(e?.post) || 0;
  if (pre > 0 && post > 0) return `${base} · ${tokens(pre)} → ${tokens(post)}`;
  if (pre > 0) return `${base} · from ${tokens(pre)}`;
  return base;
}

/** How many completed compactions `messages` already holds. */
export function compactCount(messages) {
  let n = 0;
  for (const m of messages ?? []) if (m?.kind === "compact") n++;
  return n;
}

/** Starts tracking a compaction sent from the chat until a newer one lands in the log. */
export function startCompacting(messages, extra = {}, now = Date.now()) {
  return { count: compactCount(messages), at: now, ...extra };
}

/** Whether a compaction started from the chat (`c`) is still in flight: no newer compaction logged yet and within `maxMs`. */
export function compactingActive(c, messages, now = Date.now(), maxMs = COMPACT_MS) {
  if (!c) return false;
  return compactCount(messages) <= c.count && now - c.at <= maxMs;
}

const COMPACTING_SCREEN = /(?:^|[^\w])(?:auto-)?(?:compacting|compressing)(?:\s+(?:conversation|context|session|history))?\s*(?:\.{3}|…)(?![\w])/i;
const COMPACT_ENDED_SCREEN = /(?:^|[^\w])(?:compaction\s+(?:cancelled|canceled|failed|aborted)|was\s+not\s+compacted|conversation\s+compacted|compacted\s*\()/i;

/** How long a chat-started compaction waits before a non-compacting idle screen can clear it (ms). */
export const COMPACT_GRACE_MS = 5000;

function tailLines(screen) {
  return String(screen ?? "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(-12);
}

/**
 * Whether the terminal's screen shows the agent compacting right now (Claude Code's "Compacting conversation…",
 * Hermes's "Compressing context…", and the like): checked on the last twelve non-empty lines so earlier scrollback
 * doesn't keep it on.
 */
export function screenCompacting(screen) {
  return tailLines(screen).some(l => COMPACTING_SCREEN.test(l));
}

/** Whether the terminal's last lines say a compaction just ended (cancelled, failed, or finished). */
export function screenCompactEnded(screen) {
  const lines = tailLines(screen);
  return !lines.some(l => COMPACTING_SCREEN.test(l)) && lines.some(l => COMPACT_ENDED_SCREEN.test(l));
}

/**
 * Updates an in-flight chat-started compaction marker from a terminal screen probe: marks `seenScreen` once the
 * live spinner appears, and clears the marker if the screen says compaction ended, the spinner disappeared, or the
 * terminal stayed idle past `COMPACT_GRACE_MS`.
 * @param {{ at: number, seenScreen?: boolean } | null} c
 * @param {{ on: boolean, ended: boolean, working: boolean, now?: number }} probe
 */
export function reconcileCompacting(c, { on, ended, working, now = Date.now() }) {
  if (!c) return null;
  if (on) return c.seenScreen ? c : { ...c, seenScreen: true };
  if (ended || c.seenScreen || (!working && now - c.at > COMPACT_GRACE_MS)) return null;
  return c;
}
