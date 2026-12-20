/** Which scroll fades should show for `scrollY` inside `max = max(0, contentH - viewportH)`. */
export function fadeEdges(scrollY, contentH, viewportH) {
  const max = Math.max(0, contentH - viewportH);
  const y = Math.min(max, Math.max(0, scrollY));
  return [y > 1, y < max - 1];
}

/**
 * Whether a wheel or size event can change which fades show from `shown`: true when either the current handle position
 * or the post-wheel estimate crosses a top or bottom edge, so scrolling in the middle triggers no redraws.
 */
export function fadesChanged(shown, scrollY, contentH, viewportH, deltaY = 0) {
  const now = fadeEdges(scrollY, contentH, viewportH);
  if (now[0] !== shown[0] || now[1] !== shown[1]) return true;
  if (!deltaY) return false;
  const next = fadeEdges(scrollY - deltaY, contentH, viewportH);
  return next[0] !== shown[0] || next[1] !== shown[1];
}
