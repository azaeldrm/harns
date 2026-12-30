/** How much of the page before stays in sight after a page up or down, in px: more than the edge fades at the top and bottom. */
const OVERLAP = 64;
/**
 * A glide of a few lines: how far a press of its key goes, in px (`by`), how long the key is down, in ms, before the
 * glide goes on until it's let go (`hold`), and how fast it goes then, in px a ms (`speed`).
 */
export const LINES = { by: 72, hold: 160, speed: 1.5 };
/** A glide of a page, on a screen `view` tall: its key is down for longer before it goes on, so a press is one page. */
export const pageOf = view => ({ by: Math.max(view / 2, view - OVERLAP), hold: 220, speed: 3.5 });
/** How long a key counts as held since it was last heard, in ms, in case its release is missed: past a repeat's delay. */
const UNHEARD = 700;
/** How long a glide takes to cover most of what's left of it, in ms. */
const EASE = 90;

/** The furthest a list of rows `sizes` tall scrolls, `view` of it being on screen. */
export const endOf = (sizes, view) => Math.max(0, sizes.reduce((a, b) => a + b, 0) - view);
const within = (at, end) => Math.min(end, Math.max(0, at));

/**
 * A press, at `now`, of a glide's key of `kind` (LINES or pageOf) towards `dir` (-1 up, +1 down), in a list scrolled to
 * `at` that scrolls as far as `end`: the glide that `going` becomes, or a new one when there's none or it goes the other
 * way. The key of one still down is repeating, unless it's another kind's.
 */
export function pressGlide(going, at, end, kind, dir, now) {
  const same = going?.dir === dir;
  if (same && going.pressedAt !== null && going.kind.by === kind.by) return { ...going, heardAt: now };
  const target = within((same ? going.target : at) + dir * kind.by, end);
  return { kind, dir, at, target, movedAt: same ? going.movedAt : now, pressedAt: now, heardAt: now };
}

/**
 * A glide at `now`: closer to its target, fast at first and slower as it arrives, the target itself moving on while the
 * key is held. Null once it has arrived, `pressedAt` being null when its key is up.
 */
export function moveGlide(glide, end, now) {
  const ms = now - glide.movedAt, down = glide.pressedAt !== null && now - glide.heardAt < UNHEARD;
  const on = down && now - glide.pressedAt > glide.kind.hold ? glide.dir * glide.kind.speed * ms : 0;
  const target = within(glide.target + on, end);
  if (glide.at === target && (!on || target === 0 || target === end)) return null;
  const next = target + (glide.at - target) * Math.exp(-ms / EASE);
  return { ...glide, target, at: Math.abs(target - next) < 0.5 ? target : next, movedAt: now };
}

/**
 * The rows that let herdr scroll a list to exactly `at`, as its scroll_to_item only reaches a row's edge or middle:
 * `sizes` with the row at the middle of the screen there cut in two around a row of no height, the one to center.
 * { row, sizes }: the row cut, followed by the marker and by what's left of it, which are to be drawn empty.
 */
export function markedAt(sizes, at, view) {
  const middle = at + view / 2;
  let row = 0, top = 0;
  while (row < sizes.length - 1 && top + sizes[row] < middle) top += sizes[row++];
  const cut = Math.min(sizes[row], Math.max(0, middle - top));
  return { row, sizes: [...sizes.slice(0, row), cut, 0, sizes[row] - cut, ...sizes.slice(row + 1)] };
}

/**
 * How far the row at `offset` moved when the rows before it changed, so a list can be scrolled along with it: `was` and
 * `now` are the list's rows, each { keys, sizes }. 0 when that row is gone.
 */
export function shiftAt(was, now, offset) {
  let row = 0, top = 0;
  while (row < was.keys.length - 1 && top + was.sizes[row] <= offset) top += was.sizes[row++];
  const index = now.keys.indexOf(was.keys[row]);
  return index < 0 ? 0 : now.sizes.slice(0, index).reduce((a, b) => a + b, 0) - top;
}
