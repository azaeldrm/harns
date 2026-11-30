import { runsWith, switchCommand, tokens } from "@harns/core/model/chat/runs-with.js";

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
 * The line under the composer, as the desktop's (agent-chat sessionLine): the model (a list when the harness switches
 * models by command), the effort (a list, or a tap for the next one), the mode (a tap for the next one) and the
 * context left. `seen` holds what the screen showed after a tap, until the log catches up.
 */
export function sessionLine(meta: any, harness: any, seen: { effort?: Seen; mode?: Seen } = {}): SessionLine {
  const look = runsWith(meta, harness ?? {});
  const sw = harness?.switching ?? {};
  const model = look.model ? {
    text: look.model.name,
    choices: look.models.length && sw.model
      ? look.models.map((m: any) => ({ key: m.id, text: m.name, on: look.model!.id === m.id || String(look.model!.id).startsWith(m.id), line: switchCommand(harness, "model", { model: m.switchTo }) }))
      : [],
  } : null;
  const effortSeen = seen.effort && seen.effort.logged === look.effort ? seen.effort.text : null;
  const effortText = effortSeen ?? look.effort;
  const effortChoices: Choice[] = !sw.nextEffort && sw.effort ? look.efforts.map((e: string) => ({ key: e, text: e, on: e === effortText, line: switchCommand(harness, "effort", { effort: e, model: look.model?.id }) })) : [];
  const at = look.efforts.indexOf(effortText);
  const effort = effortText ? {
    text: effortText,
    cycle: sw.nextEffort ?? null,
    choices: effortChoices,
    // how full the bolt is: the level's place in the harness's list (outline at the lowest, solid at the highest)
    level: at < 0 || look.efforts.length < 2 ? 0.5 : at / (look.efforts.length - 1),
    next: effortChoices.length ? effortChoices[(Math.max(0, at) + 1) % effortChoices.length] : null,
  } : null;
  const modeSeen = seen.mode && seen.mode.logged === (look.mode?.key ?? null) ? seen.mode.text : null;
  const modeText = modeSeen ?? look.mode?.text;
  const mode = modeText ? { text: shortMode(modeText), full: modeText, key: modeKey(harness, modeText, modeSeen ? null : look.mode?.key), logged: look.mode?.key ?? null, cycle: sw.nextMode ?? null } : null;
  const c = look.context;
  const left = c ? (c.share != null ? `${100 - c.share}%` : tokens(c.used)) : null;
  return { model, effort, mode, left, share: c?.share != null ? 100 - c.share : null, screen: { effort: sw.screenEffort, mode: sw.screenMode } };
}

/** The value a harness shows on its screen for a mode or effort (its pattern's first group, by display name), or null. */
export function screenValue(read: { pattern: string; names?: Record<string, string>; none?: string } | undefined, screen: string, last = false): string | null {
  if (!read) return null;
  const tail = screen.split("\n").slice(-12).join("\n");
  const found = [...tail.matchAll(new RegExp(read.pattern, "gi"))].at(-1)?.[1];
  if (found) return read.names?.[found] ?? read.names?.[found.toLowerCase()] ?? found;
  return last ? read.none ?? null : null;
}

/** A mode's key from its display name (the harness's own names: "Accept edits" → "acceptEdits"), or the logged key. */
export function modeKey(harness: any, text: string, logged?: string | null): string {
  if (logged) return logged;
  const found = Object.entries(harness?.modes ?? {}).find(([, name]) => String(name).toLowerCase() === text.toLowerCase());
  return found?.[0] ?? text.toLowerCase().replace(/ mode$/, "");
}

/** The icon for each mode: ask (a question), edits (a pen), plan (a page), auto (play), bypass (a shield, in red). */
export const MODE_ICONS: Record<string, string> = {
  default: "question", acceptEdits: "square-pen", plan: "file-text", auto: "play", bypassPermissions: "shield", dontAsk: "minus",
};
