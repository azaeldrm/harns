/**
 * Packing a response's copy row (copy button, linked file chips, and turn stats) into lines that fit the chat column,
 * and placing a click on one of its file chips across wrapped lines.
 */
import { tokens } from "./model/runs-with.js";
import { turnDuration } from "./time.js";
import { packLines } from "./column.js";

export const COPY_BUTTON = 24;
export const COPY_GAP = 12;
export const CHIP_GAP = 4;
export const COPY_ROW_H = 24;
export const COPY_LINE_GAP = 4;

/**
 * A file chip's width, set rather than left to its text, so a click can be placed on a chip by its coordinates
 * (fileChipInLines): about 8 px a capital or digit and 6.5 px another character, at most 180, the name cut short past
 * that.
 */
export function chipWidth(name) {
  const text = String(name), wide = (text.match(/[A-Z0-9]/g) ?? []).length;
  return Math.min(180, 38 + Math.ceil(wide * 8 + (text.length - wide) * 6.5));
}

/** Conservative width estimate (px) for a turn stat item (12 px icon, 5 px gap, 11.5 px text) so it wraps before clipping. */
export function statWidth(text) {
  return 21 + Math.ceil(String(text).length * 7.2);
}

/** A response's copy-row items in display order: copy button, any linked file chips, then any turn stats. */
export function copyItems(m) {
  const items = [{ kind: "copy", w: COPY_BUTTON, gap: 0 }];
  const files = m?.files ?? [];
  files.forEach((file, index) => items.push({ kind: "file", file, index, w: chipWidth(file.name), gap: index === 0 ? COPY_GAP : CHIP_GAP }));
  const s = !m?.prompt ? m?.stats : null;
  if (s) {
    if (s.secs != null) {
      const text = turnDuration(s.secs);
      items.push({ kind: "stat", glyph: "clock", text, tip: "How long the turn took", w: statWidth(text), gap: COPY_GAP });
    }
    if (s.out) {
      const text = `${tokens(s.out)} tokens`;
      items.push({ kind: "stat", glyph: "coins", text, tip: "Tokens the agent wrote this turn (thinking included)", w: statWidth(text), gap: COPY_GAP });
    }
    if (s.tps != null) {
      const text = `${Math.round(s.tps)}tk/s`;
      items.push({ kind: "stat", glyph: "circle-gauge", text, tip: "Tokens per second while the agent was writing (tool time left out)", w: statWidth(text), gap: COPY_GAP });
    }
  }
  return items;
}

/**
 * Packs a response's copy-row items into lines of at most `maxWidth` design px, spilling items that don't fit onto the
 * next line. Each returned item carries its `x` offset from the column's left edge and leading `gap`.
 */
export function packCopyRow(m, maxWidth) {
  return packLines(copyItems(m), maxWidth);
}

/** Which file chip lies at `(x, y)` (design px from the column's left edge and the copy row's top), or null. */
export function fileChipInLines(lines, x, y) {
  if (!Number.isFinite(x) || !lines?.length) return null;
  const withFiles = lines.map((line, i) => [line, i]).filter(([line]) => line.some(item => item.kind === "file"));
  if (!withFiles.length) return null;
  let line = withFiles[0][0];
  if (withFiles.length > 1 && Number.isFinite(y)) {
    const li = Math.floor(y / (COPY_ROW_H + COPY_LINE_GAP));
    if (li < 0 || li >= lines.length) return null;
    const within = y - li * (COPY_ROW_H + COPY_LINE_GAP);
    if (within < 0 || within > COPY_ROW_H) return null;
    line = lines[li];
  }
  for (const item of line) {
    if (item.kind === "file" && x >= item.x && x <= item.x + item.w) return item.file;
  }
  return null;
}
