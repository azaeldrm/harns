/**
 * Chat column geometry from the pane's width: horizontal padding, inner column width for both rendering and off-screen
 * row measurement, left offset for click hit-testing, and generic horizontal line packing so narrow panes (< 360 px)
 * never collide rows or footer controls.
 */
import { COLUMN_MAX } from "./chat-column.js";

export { COLUMN_MAX };
export const MIN_PANE_WIDTH = 80;
export const WIDTH_SETTLE_PX = 2;

export function columnMetrics(width, maxWidth = COLUMN_MAX) {
  const w = Number.isFinite(width) && width > 0 ? Math.floor(width) : maxWidth;
  const pad = w < 360 ? 12 : 24;
  const inner = Math.min(maxWidth, Math.max(MIN_PANE_WIDTH, w - 2 * pad - 2));
  const left = Math.max(pad, (w - inner) / 2);
  return { pad, inner, left };
}

/**
 * Packs `{ w, gap, ... }` items into lines of at most `maxWidth` design px, spilling items that don't fit onto the
 * next line. Each returned item carries its `x` offset from the line's left edge and leading `gap`.
 */
export function packLines(items, maxWidth) {
  const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : Infinity;
  const lines = [];
  let line = [], x = 0;
  for (const item of items) {
    let gap = line.length ? (item.gap ?? 0) : 0;
    if (line.length && x + gap + item.w > limit) {
      lines.push(line);
      line = [];
      x = 0;
      gap = 0;
    }
    line.push({ ...item, x: x + gap, gap });
    x += gap + item.w;
  }
  if (line.length) lines.push(line);
  return lines;
}

/** Conservative width estimate (px) for a compact 11.5 px footer pill (icon + text + optional padding/bar). */
export function pillWidth(text, extra = 29) {
  return extra + Math.ceil(String(text ?? "").length * 7.2);
}
