import { tokens } from "@harns/core/model/chat/runs-with.js";
import { sessionLine as coreLine } from "@harns/core/model/chat/session-line.js";

/** One entry of a picker: what it shows, whether it's current, and the line that switches to it. */
export type Choice = { key: string; text: string; on: boolean; line: string | null };
/** A mode or effort read off the screen after a cycle, kept while the log still has the value it had then. */
export type Seen = { logged: string | null; text: string };

export type SessionLine = {
  /** The model, with the models to switch to (empty when the harness can't switch by command). */
  model: { text: string; choices: Choice[] } | null;
  /** The effort: a list to pick from, or keys that move to the next one (Pi's Shift+Tab). */
  effort: { text: string; choices: Choice[]; cycle: string[] | null; level: number; next: Choice | null } | null;
  /** The permission mode; `cycle` is the keys that move to the next one. */
  mode: { text: string; full: string; key: string; logged: string | null; cycle: string[] | null } | null;
  /** The context left: "62%" of the window, or the tokens used when the window isn't known. */
  left: string | null;
  /** The share of the context window still free (0..100), when the window is known: the heart's fill. */
  share: number | null;
  /** Read off the screen after a cycle: { pattern, names, none } per the harness's switching. */
  screen: { effort?: any; mode?: any };
};

/** The phone's short name for a mode: "Auto mode" → "Auto", "Accept edits" as is. */
export const shortMode = (text: string) => text.replace(/ mode$/i, "");

/**
 * The line under the composer, from core's sessionLine (the same data the desktop's line draws): the model (a list when
 * the harness switches models by command), the effort (a list, or a tap for the next one), the mode (a tap for the
 * next one, shown by its short name) and the context left. `seen` holds what the screen showed after a tap.
 */
export function sessionLine(meta: any, harness: any, seen: { effort?: Seen; mode?: Seen } = {}): SessionLine {
  const line = coreLine(meta, harness, seen);
  const c = line.context;
  const share = c?.share != null ? 100 - c.share : null;
  return {
    model: line.model ? { text: line.model.text, choices: line.model.choices } : null,
    effort: line.effort ? { text: line.effort.text, choices: line.effort.choices, cycle: line.effort.cycle, level: line.effort.level, next: line.effort.next } : null,
    mode: line.mode ? { text: shortMode(line.mode.text), full: line.mode.text, key: line.mode.key, logged: line.mode.logged, cycle: line.mode.cycle } : null,
    left: c ? (share != null ? `${share}%` : tokens(c.used)) : null,
    share,
    screen: line.screen,
  };
}

export { modeKey, screenValue } from "@harns/core/model/chat/session-line.js";

/** The icon for each mode: ask (a question), edits (a pen), plan (a page), auto (play), bypass (a shield, in red). */
export const MODE_ICONS: Record<string, string> = {
  default: "question", acceptEdits: "square-pen", plan: "file-text", auto: "play", bypassPermissions: "shield", dontAsk: "minus",
};
