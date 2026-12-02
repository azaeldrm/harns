// The line under a chat's message box, as data, shared by the desktop (agent-chat) and the phone: the model with the
// models to switch to, the effort (a list, or keys for the next one), the permission mode (keys for the next one) and
// the context. Each draws it its own way. `seen` holds what the screen showed after a tap, until the log catches up
// (the log records a mode or effort only with a message, so the screen is what's current).
import { runsWith, switchCommand } from "./runs-with.js";

/**
 * { model, effort, mode, context, screen }:
 * - model: { text, id, choices: [{ key, text, on, line }] } (no choices when the harness can't switch by command)
 * - effort: { text, choices, cycle (keys for the next one, or null), level (0..1, the place in the list), next }
 * - mode: { text, key, logged, cycle }
 * - context: { used, window, share (percent used) } as runsWith reads it
 * - screen: { effort, mode }: how to read each off the screen after a cycle (screenValue)
 */
export function sessionLine(meta, harness, seen = {}) {
  const look = runsWith(meta, harness ?? {});
  const sw = harness?.switching ?? {};
  const model = look.model ? {
    text: look.model.name,
    id: look.model.id,
    choices: look.models.length && sw.model
      ? look.models.map((m) => ({ key: m.id, text: m.name, on: look.model.id === m.id || String(look.model.id).startsWith(m.id), line: switchCommand(harness, "model", { model: m.switchTo }) }))
      : [],
  } : null;
  const effortSeen = seen.effort && seen.effort.logged === look.effort ? seen.effort.text : null;
  const effortText = effortSeen ?? look.effort;
  const choices = !sw.nextEffort && sw.effort
    ? look.efforts.map((e) => ({ key: e, text: e, on: e === effortText, line: switchCommand(harness, "effort", { effort: e, model: look.model?.id }) }))
    : [];
  const at = look.efforts.indexOf(effortText);
  const effort = effortText ? {
    text: effortText,
    logged: look.effort,
    cycle: sw.nextEffort ?? null,
    choices,
    // how full a level icon is: its place in the harness's list (the lowest empty, the highest full)
    level: at < 0 || look.efforts.length < 2 ? 0.5 : at / (look.efforts.length - 1),
    next: choices.length ? choices[(Math.max(0, at) + 1) % choices.length] : null,
  } : null;
  const modeSeen = seen.mode && seen.mode.logged === (look.mode?.key ?? null) ? seen.mode.text : null;
  const modeText = modeSeen ?? look.mode?.text;
  const mode = modeText ? { text: modeText, key: modeKey(harness, modeText, modeSeen ? null : look.mode?.key), logged: look.mode?.key ?? null, cycle: sw.nextMode ?? null } : null;
  return { model, effort, mode, context: look.context ?? null, screen: { effort: sw.screenEffort, mode: sw.screenMode } };
}

/**
 * The value a harness shows on its screen for a mode or effort: its pattern's first group in the last 12 lines, by
 * display name (`names`); with `last` (the final try), `none` when nothing matched; else null.
 */
export function screenValue(read, screen, last = false) {
  if (!read) return null;
  const tail = String(screen ?? "").split("\n").slice(-12).join("\n");
  const found = [...tail.matchAll(new RegExp(read.pattern, "gi"))].at(-1)?.[1];
  if (found) return read.names?.[found] ?? read.names?.[found.toLowerCase()] ?? found;
  return last ? read.none ?? null : null;
}

/** A mode's key from its display name (the harness's own names: "Accept edits" → "acceptEdits"), or the logged key. */
export function modeKey(harness, text, logged) {
  if (logged) return logged;
  const found = Object.entries(harness?.modes ?? {}).find(([, name]) => String(name).toLowerCase() === String(text).toLowerCase());
  return found?.[0] ?? String(text).toLowerCase().replace(/ mode$/, "");
}
