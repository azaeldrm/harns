/**
 * When a view's text changes with time alone, so it redraws then and not on a blanket timer: herdr redraws a view by
 * itself when the data it reads changes, and these name the moments the rest changes (an age's next minute, a stats
 * sample going stale, a quota window resetting, the next day), for bookRedraw to wake it once at the soonest.
 */

/** How long a machine's stats sample counts as fresh, in ms: older, its readings show as unavailable. */
export const STATS_FRESH_MS = 15000;

/** When a stats sample from shared `machine.stats` stops counting as fresh (ms since the epoch), or null for none. */
export function statsStaleAt(sample) {
  return sample && !sample.error && Number.isFinite(sample.at) ? sample.at + STATS_FRESH_MS + 1 : null;
}

/**
 * How long a machine's stats stand unpublished while what they show holds still, in ms: well inside STATS_FRESH_MS, so
 * a machine that keeps answering never shows as unavailable.
 */
export const STATS_AGAIN_MS = 5000;

/**
 * How long a held-back sample waits for the next one before it's published anyway, in ms: past it the probe is late,
 * so the readers get the newest sample's time and show the machine as unavailable when they always did, STATS_FRESH_MS
 * after its last reading.
 */
export const STATS_LATE_MS = 2000;

/** A share as the stats show it, in whole percent, or null when there's none. */
const shownShare = v => (Number.isFinite(v) ? Math.round(v) : null);

/**
 * Shared `machine.stats` after machine `id`'s probe, or at `now` (ms) while its next probe is under way: `entry`
 * ({ cpu, memory, gpu, at }, its newest sample, or null when it has no reading) put in `published`, the map last
 * published. Null when publishing it would change nothing shown: no entry where there was none, the very entry
 * published, or the same CPU and memory in whole percent and the same GPU lines as the published one, the sample under
 * STATS_AGAIN_MS newer than that and under STATS_LATE_MS old.
 */
export function nextStats(published, id, entry, now = entry?.at) {
  const all = published ?? {};
  const before = all[id];
  if (!entry) {
    if (!before) return null;
    const next = { ...all };
    delete next[id];
    return next;
  }
  const shown = before && shownShare(before.cpu) === shownShare(entry.cpu) && shownShare(before.memory) === shownShare(entry.memory)
    && JSON.stringify(before.gpu ?? null) === JSON.stringify(entry.gpu ?? null);
  if (shown && entry.at <= before.at) return null;
  const held = shown && entry.at - before.at < STATS_AGAIN_MS && now - entry.at < STATS_LATE_MS;
  return held ? null : { ...all, [id]: entry };
}

/**
 * When an age shown as time.js's age() does ("<1m", "5m", "3h", "2d") of something since `since` next reads
 * differently at `now`: the next whole minute under an hour, the next whole hour under a day, then the next whole day.
 */
export function ageChangesAt(since, now) {
  if (!Number.isFinite(since)) return null;
  const minutes = Math.floor((now - since) / 60000);
  const step = minutes < 60 ? 60000 : minutes < 1440 ? 3600000 : 86400000;
  return since + (Math.max(0, Math.floor((now - since) / step)) + 1) * step;
}

/** The next local midnight after `now`, when "today" moves on. */
export function nextDayAt(now) {
  const day = new Date(now);
  day.setHours(24, 0, 0, 0);
  return day.getTime();
}

/**
 * When the next of the account limits in shared `machine.usage` (`usage`) resets after `now` (ms), each service's
 * 5-hour and 7-day windows and those of its other models (`also`): usage.js's current() shows it full from then.
 */
export function quotaResetAt(usage, now) {
  const windows = Object.values(usage ?? {}).flatMap(r => [r?.fiveHour, r?.sevenDay,
    ...(r?.also ?? []).flatMap(g => [g?.fiveHour, g?.sevenDay])]);
  return soonest(windows.map(w => Number.isFinite(w?.resetsAt) ? w.resetsAt * 1000 : null), now);
}

/**
 * Whether two maps hold the same values by key, whatever order their keys were set in: a shared key is written only
 * when it isn't so, as every copy that reads it draws again on a write.
 */
export function sameEntries(a, b) {
  const keys = Object.keys(a ?? {});
  return keys.length === Object.keys(b ?? {}).length && keys.every(k => Object.hasOwn(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/** The earliest of `times` (ms since the epoch) still after `now`, or null when none is. */
export function soonest(times, now) {
  const later = times.filter(at => Number.isFinite(at) && at > now);
  return later.length ? Math.min(...later) : null;
}

/**
 * Draws `view` again at once when the moment its booking named has passed by the wall clock (`now`) without the
 * booking firing: a timer counts time the computer was awake, so after a sleep it can fire long after what it waits
 * for. Says whether it redrew; it does nothing when nothing is due.
 */
export function catchUpRedraw(view, cx, now = Date.now()) {
  const booked = view.redrawBooked;
  if (!booked || now < booked.at) return false;
  booked.task.cancel();
  view.redrawBooked = null;
  cx.notify();
  return true;
}

/**
 * Keeps one redraw of `view` booked for `at` (ms since the epoch, null for none) with `cx`'s timer: called from each
 * render with the soonest moment what it drew changes. A booking for the same moment stands; another replaces it.
 */
export function bookRedraw(view, cx, at, now = Date.now()) {
  const booked = view.redrawBooked;
  if (booked && booked.at === at) return;
  booked?.task.cancel();
  view.redrawBooked = at == null ? null : {
    at,
    task: cx.timer.after(Math.max(0, at - now), cx => { view.redrawBooked = null; cx.notify(); }),
  };
}
