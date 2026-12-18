export const FOLDED_LEFT = "harns.responsive.left-width";
export const FOLDED_RIGHT = "harns.responsive.right";
export const BOTH_HIDDEN = "harns.responsive.both-hidden";
export const SIDEBAR_WIDTH = 340;

const MIN_CHAT = 500;
const RESTORE_MARGIN = 24;
const WORK_PADDING = 24;

/** Reads the drawable window width in the same units as layout block sizes. */
export function workspaceWidth(settings) {
  return globalThis.window?.viewport_size?.().width / (Number(settings()?.zoom) || 1);
}

/** Converts a horizontal pointer movement into a sidebar width within its layout bounds. */
export function draggedWidth(sidebar, initialWidth, delta) {
  const width = Math.round(initialWidth + (sidebar.id === "right" ? -delta : delta));
  return Math.max(sidebar.min ?? 0, Math.min(sidebar.max ?? Infinity, width));
}

/** Tells whether the chat has room for the right panel and the preferred left sidebar width. */
export function rightFits(width, sidebar, right, savedLeft, restoring = false) {
  const leftWidth = sidebar?.hidden ? 0 : savedLeft ?? sidebar?.size?.px ?? 0;
  const rightWidth = right?.size?.px ?? 0;
  const dividers = Number(leftWidth > 0) + Number(rightWidth > 0);
  return !Number.isFinite(width)
    || width - leftWidth - rightWidth - WORK_PADDING - dividers >= MIN_CHAT + (restoring ? RESTORE_MARGIN : 0);
}

/**
 * Hides both sidebars at once, keeping in `BOTH_HIDDEN` which of them were open, or with both already hidden brings
 * those back. With none kept (both closed some other way) it opens the left one, and the right one when it has a view
 * to show (`rightView`).
 */
export function toggleSidebars({ sidebar, right, rightView, shared, setShared, run }) {
  if (!sidebar || !right) return;
  if (!sidebar.hidden || !right.hidden) {
    setShared(BOTH_HIDDEN, { sidebar: !sidebar.hidden, right: !right.hidden });
    if (shared(FOLDED_RIGHT) === true) setShared(FOLDED_RIGHT, null);
    if (!sidebar.hidden) run("layout.hide", { id: "sidebar" });
    if (!right.hidden) run("layout.hide", { id: "right" });
    return;
  }
  const kept = shared(BOTH_HIDDEN);
  setShared(BOTH_HIDDEN, null);
  const open = kept && typeof kept === "object" ? kept : { sidebar: true, right: Boolean(rightView) };
  if (open.sidebar) run("layout.show", { id: "sidebar" });
  if (open.right) run("layout.show", { id: "right" });
}

/** Tells whether both sidebars are hidden by `toggleSidebars`, so nothing else opens one until it's pressed again. */
export function bothHidden(sidebar, right, shared) {
  return Boolean(shared(BOTH_HIDDEN)) && Boolean(sidebar?.hidden) && Boolean(right?.hidden);
}

/** Folds the right panel first and restores the left first, keeping automatic changes separate from manual choices. */
export function fitSidebars({ width, previousWidth, sidebar, right, rail, shared, setShared, run }) {
  if (!(width > 0) || !sidebar || !right) return;
  const currentLeft = sidebar.size?.px;
  let savedLeft = shared(FOLDED_LEFT);
  if (savedLeft != null && currentLeft !== rail) {
    setShared(FOLDED_LEFT, null);
    savedLeft = null;
  }
  const foldedRight = shared(FOLDED_RIGHT) === true;
  if (width === previousWidth) {
    if (foldedRight && !right.hidden) setShared(FOLDED_RIGHT, null);
    return;
  }

  const leftWidth = sidebar.hidden ? 0 : savedLeft ?? currentLeft ?? 0;
  const leftFits = width - leftWidth - WORK_PADDING - Number(leftWidth > 0) >= MIN_CHAT + (savedLeft == null ? 0 : RESTORE_MARGIN);
  if (!right.hidden && !rightFits(width, sidebar, right, savedLeft)) {
    setShared(FOLDED_RIGHT, true);
    run("layout.hide", { id: "right" });
  }
  if (!sidebar.hidden && savedLeft == null && currentLeft >= 160 && !leftFits) {
    setShared(FOLDED_LEFT, currentLeft);
    run("layout.resize", { id: "sidebar", px: rail });
  } else if (savedLeft != null && leftFits) {
    setShared(FOLDED_LEFT, null);
    run("layout.resize", { id: "sidebar", px: savedLeft });
  }
  if (right.hidden && foldedRight && rightFits(width, sidebar, right, savedLeft, true)) {
    setShared(FOLDED_RIGHT, null);
    run("layout.show", { id: "right" });
  }
}
