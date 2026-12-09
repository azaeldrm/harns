/**
 * The sidebar's activity chart: each day's tokens, kept past what the harnesses' logs still hold, and laid out as weeks
 * of days with a level each, as GitHub draws a year of contributions.
 */
import { dailyUsage, dayKey } from './token-usage.js';

/** The most weeks the chart shows, however wide the sidebar: a year. */
export const MOST_WEEKS = 53;

/**
 * How many days each usage reading asks every machine for, and how many days of totals are kept: the chart's widest,
 * so it starts from all the logs still hold.
 */
export const ACTIVITY_DAYS = MOST_WEEKS * 7;

/**
 * How many weeks fit across `width` (design px) as columns `square` wide and `gap` apart: at least four, at most
 * MOST_WEEKS.
 */
export function weeksThatFit(width, square, gap) {
  return Math.max(4, Math.min(MOST_WEEKS, Math.floor((width + gap) / (square + gap))));
}

/**
 * `kept` (`{day key: fresh tokens}`) with each day of the reading `byMachine` (shared `usage.tokens`'s hours) that had
 * use, every day the larger of what was kept and what was read, since a log its harness has deleted reads as less than
 * was spent. Days older than ACTIVITY_DAYS are dropped. The same object when nothing changed.
 */
export function keepActivity(kept, byMachine, now = Date.now()) {
  const next = { ...(kept ?? {}) };
  let changed = !kept;
  for (const d of dailyUsage(byMachine, now, ACTIVITY_DAYS)) {
    if (d.fresh > (next[d.key] ?? 0)) { next[d.key] = d.fresh; changed = true; }
  }
  const oldest = new Date(now);
  oldest.setDate(oldest.getDate() - ACTIVITY_DAYS);
  for (const key of Object.keys(next)) if (key < dayKey(oldest.getTime())) { delete next[key]; changed = true; }
  return changed ? next : kept;
}

/** The fresh tokens `kept` holds for the year of `now`, from its 1 January. */
export function yearTotal(kept, now = Date.now()) {
  const from = `${new Date(now).getFullYear()}-01-01`;
  return Object.entries(kept ?? {}).reduce((sum, [key, tokens]) => (key >= from ? sum + tokens : sum), 0);
}

/**
 * The chart for `kept`: `count` weeks as columns, oldest first, each the seven days from Sunday, today's week cut short (null
 * after today); each day its key, start, tokens and level, 0 for none and 1 to 4 by the quartiles of the shown days that
 * had use. `total` is the shown days' tokens.
 */
export function activityWeeks(kept, count, now = Date.now()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const first = new Date(end);
  first.setDate(end.getDate() - end.getDay() - (count - 1) * 7);
  const weeks = Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const day = new Date(first);
    day.setDate(first.getDate() + w * 7 + d);
    if (day > end) return null;
    const key = dayKey(day.getTime());
    return { key, start: day.getTime(), tokens: kept?.[key] ?? 0, level: 0 };
  }));
  const days = weeks.flat().filter(Boolean);
  const used = days.map(d => d.tokens).filter(v => v > 0).sort((a, b) => a - b);
  const cut = share => used[Math.max(0, Math.ceil(share * used.length) - 1)];
  const cuts = [cut(0.25), cut(0.5), cut(0.75)];
  for (const d of days) d.level = d.tokens <= 0 ? 0 : 1 + cuts.filter(c => d.tokens > c).length;
  return { weeks, total: days.reduce((sum, d) => sum + d.tokens, 0) };
}
