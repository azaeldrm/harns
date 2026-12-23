import type { machineRows } from "@harns/core/model/agents.js";

export type TreeRow = ReturnType<typeof machineRows>[number];

/** One top-level agent row grouped with its nested sub-agent rows so they lift and move together. */
export type AgentBlock = {
  key: string;
  row: TreeRow;
  subs: TreeRow[];
};

/** Long-press duration before a machine or agent row activates for details/actions or drag (matches the rest of the tree). */
export const HOLD_MS = 350;
/** Movement in px after a 350 ms hold that turns a long press into a drag instead of opening its sheet. */
export const DRAG_SLOP = 8;
/** Fallback height for a draggable block before `onLayout` reports its measured height. */
export const DEFAULT_BLOCK_HEIGHT = 64;
/** Distance from the top or bottom edge of the list that starts auto-scrolling during a drag. */
export const EDGE_ZONE = 64;
/** Maximum scroll step (px per ~16 ms tick) when the finger is right at the edge of the list. */
export const EDGE_MAX_STEP = 10;

/**
 * Splits a machine's flat `machineRows` into pinned agent blocks, unpinned agent blocks (each carrying its sub-agents),
 * and trailing plain terminals.
 */
export function groupAgentBlocks(
  rows: TreeRow[],
  keyOf: (row: TreeRow) => string,
): { pinned: AgentBlock[]; unpinned: AgentBlock[]; terminals: TreeRow[] } {
  const pinned: AgentBlock[] = [];
  const unpinned: AgentBlock[] = [];
  const terminals: TreeRow[] = [];
  let current: AgentBlock | null = null;
  for (const r of rows) {
    if (r.kind === "agent") {
      current = { key: keyOf(r), row: r, subs: [] };
      (r.view.pinned ? pinned : unpinned).push(current);
    } else if (r.kind === "sub" && current) {
      current.subs.push(r);
    } else {
      current = null;
      terminals.push(r);
    }
  }
  return { pinned, unpinned, terminals };
}

/** Clamps a vertical drag offset `rawY` so block `from` stays strictly inside its group's bounds. */
export function clampDragY(heights: number[], from: number, rawY: number): number {
  "worklet";
  const n = heights.length;
  if (from < 0 || from >= n || n <= 1) return 0;
  let top = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const h = heights[i] ?? DEFAULT_BLOCK_HEIGHT;
    if (i < from) top += h;
    total += h;
  }
  const own = heights[from] ?? DEFAULT_BLOCK_HEIGHT;
  const minY = top === 0 ? 0 : -top;
  const maxY = Math.max(0, total - top - own);
  return Math.max(minY, Math.min(maxY, rawY)) || 0;
}

/**
 * Slot index (`0 .. n-1`) where block `from` lands at offset `dragY`: compares the dragged block's top against the
 * midpoint of each other block in the remaining stack, so variable-height blocks (agents with sub-agents) never
 * oscillate across boundaries.
 */
export function targetSlot(heights: number[], from: number, dragY: number): number {
  "worklet";
  const n = heights.length;
  if (from < 0 || from >= n || n <= 1) return from;
  let fromTop = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const h = heights[i] ?? DEFAULT_BLOCK_HEIGHT;
    if (i < from) fromTop += h;
    total += h;
  }
  const own = heights[from] ?? DEFAULT_BLOCK_HEIGHT;
  const maxTop = Math.max(0, total - own);
  const currentTop = Math.max(0, Math.min(maxTop, fromTop + dragY));
  let acc = 0;
  let slot = 0;
  for (let i = 0; i < n; i++) {
    if (i === from) continue;
    const h = heights[i] ?? DEFAULT_BLOCK_HEIGHT;
    if (currentTop >= acc + h / 2) {
      slot++;
      acc += h;
    } else {
      break;
    }
  }
  return slot;
}

/** Vertical translation for a non-dragged block `index` making room while block `from` hovers over slot `to`. */
export function blockShift(index: number, from: number, to: number, draggedHeight: number): number {
  "worklet";
  if (from < 0 || to < 0 || from === to || index === from) return 0;
  if (from < to && index > from && index <= to) return -draggedHeight;
  if (from > to && index >= to && index < from) return draggedHeight;
  return 0;
}

/**
 * Signed scroll step (px) while a finger at window coordinate `absoluteY` nears the top or bottom of a list viewport;
 * returns `0` away from the edges or when already scrolled to that end.
 */
export function edgeScrollStep(
  absoluteY: number,
  viewportTop: number,
  viewportHeight: number,
  scrollY: number,
  contentHeight: number,
): number {
  if (viewportHeight <= 0 || contentHeight <= viewportHeight) return 0;
  const maxScroll = contentHeight - viewportHeight;
  const rel = absoluteY - viewportTop;
  if (rel < EDGE_ZONE && scrollY > 0) {
    const ratio = Math.min(1, Math.max(0, (EDGE_ZONE - rel) / EDGE_ZONE));
    return -Math.max(1, Math.round(EDGE_MAX_STEP * ratio));
  }
  const fromBottom = viewportHeight - rel;
  if (fromBottom < EDGE_ZONE && scrollY < maxScroll) {
    const ratio = Math.min(1, Math.max(0, (EDGE_ZONE - fromBottom) / EDGE_ZONE));
    return Math.max(1, Math.round(EDGE_MAX_STEP * ratio));
  }
  return 0;
}
