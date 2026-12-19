import { dailyUsage, dayKey } from '../layouts/harns/mods/harns-stats/token-usage.js';
import { modelKey, modelMix, modelName, modelFamily, spanDays, todayStats, weekByHarness } from '../layouts/harns/mods/harns-stats/stats.js';
import { activityView, modelsOver, tokenFigures } from '../layouts/harns/mods/harns-stats/stats-parts.js';
import { steady } from '../layouts/harns/mods/harns-stats/steady.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** dailyUsage as it was, a date worked out for each quarter hour: what the faster one must still give. */
function dailyByDate(byMachine, now, count) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(d.getDate() - i);
    days.push({ key: dayKey(d.getTime()), start: d.getTime(), harnesses: {}, fresh: 0, cached: 0, today: i === 0 });
  }
  const index = new Map(days.map((d, i) => [d.key, i]));
  for (const machine of Object.values(byMachine ?? {})) {
    for (const [harness, hours] of Object.entries(machine ?? {})) {
      for (const [hour, value] of Object.entries(hours ?? {})) {
        if (Number(hour) < days[0].start / 1000) continue;
        const i = index.get(dayKey(Number(hour) * 1000));
        if (i === undefined || !Array.isArray(value)) continue;
        const [fresh = 0, cached = 0] = value.map(Number);
        const slot = days[i].harnesses[harness] ??= { fresh: 0, cached: 0 };
        slot.fresh += fresh; slot.cached += cached;
        days[i].fresh += fresh; days[i].cached += cached;
      }
    }
  }
  return days;
}

/** modelMix as it was, every key worked out afresh. */
function mixByKey(byMachine, now, count) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (count - 1));
  const totals = new Map();
  for (const machine of Object.values(byMachine ?? {}))
    for (const hours of Object.values(machine ?? {}))
      for (const [hour, value] of Object.entries(hours ?? {})) {
        if (Number(hour) < start.getTime() / 1000 || !value?.[2]) continue;
        for (const [id, n] of Object.entries(value[2])) {
          const key = modelKey(id);
          if (key !== null && Number(n) > 0) totals.set(key, (totals.get(key) ?? 0) + Number(n));
        }
      }
  return [...totals].map(([key, fresh]) => ({ key, name: modelName(key), family: modelFamily(key), fresh })).sort((a, b) => b.fresh - a.fresh);
}

const MODELS = ['claude-opus-5-5', 'gpt-6.1-sol-high', 'qwen3.8:27b-q8_0', '<synthetic>', 'gemini-4-neon-low'];

/** A reading every quarter hour around `now`, back past a year and a day ahead, with odd slots among them. */
function reading(now) {
  const hours = { a: { claude: {}, codex: {} }, b: { pi: {} } };
  const first = Math.floor(now / 900000) * 900 - 400 * 86400;
  for (let s = first, n = 0; s <= now / 1000 + 86400; s += 900 * 7, n++) {
    const harness = n % 3 === 0 ? hours.b.pi : n % 2 ? hours.a.claude : hours.a.codex;
    harness[String(s)] = [n * 10 + 1, n, { [MODELS[n % MODELS.length]]: n * 10 + 1 }];
  }
  hours.a.claude['not-a-slot'] = [5, 5];
  hours.a.codex[String(Math.floor(now / 900000) * 900)] = 'not an array';
  hours.b.pi[String(Math.floor(now / 900000) * 900 - 900)] = [7];
  return hours;
}

for (const zone of ['UTC', 'America/New_York', 'Asia/Kolkata', 'Australia/Lord_Howe', 'America/Santiago']) {
  process.env.TZ = zone;
  for (const when of [[2026, 2, 9, 1, 30], [2026, 10, 2, 23, 59], [2026, 11, 19, 0, 0], [2026, 3, 6, 12, 0]]) {
    const now = new Date(...when).getTime();
    const hours = reading(now);
    const label = `${zone} ${dayKey(now)}`;
    check(`${label}: days found by their starts add up as by their dates`,
      [1, 7, 14, 30, 371].every(count => same(dailyUsage(hours, now, count), dailyByDate(hours, now, count))));
    const figures = tokenFigures(null, hours, 1, now);
    check(`${label}: the figures' today and week are todayStats's and weekByHarness's`,
      same(figures.today, todayStats(hours, now)) && same(figures.week, weekByHarness(hours, now)) && same(figures.days, dailyUsage(hours, now, 14)));
    check(`${label}: the model mix with remembered keys is the one worked out afresh`,
      [14, 30, 400].every(count => same(modelMix(hours, now, count), mixByKey(hours, now, count))) && same(modelsOver(figures, 'year'), mixByKey(hours, now, spanDays('year', now))));
  }
}
process.env.TZ = 'UTC';

const now = Date.UTC(2026, 11, 19, 15, 0);
const hours = reading(now);
const figures = tokenFigures(null, hours, 1, now);
check('figures are kept while the reading and the day stay the same, though the hours are a new copy',
  tokenFigures(figures, structuredClone(hours), 1, now + 3600000) === figures);
check('a new reading works the figures out again', tokenFigures(figures, hours, 2, now) !== figures);
const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
const next = tokenFigures(figures, hours, 1, midnight.getTime());
check('the day turning works the figures out again, today moving on', next !== figures && next.days.at(-1).key === dayKey(midnight.getTime()) && next.days.at(-2).key === dayKey(now));
check('a span is worked out once a reading', modelsOver(figures, '30') === modelsOver(figures, '30'));

const kept = { '2026-12-18': { a: 100 }, '2026-12-19': { a: 50, b: 25 } };
const first = steady(undefined, kept);
check('nothing read yet takes the value', first.value === kept && steady(undefined, null).value === null);
check('a copy that holds the same gives the last one back', steady(first, structuredClone(kept)) === first);
const grown = { ...kept, '2026-12-19': { a: 60, b: 25 } };
check('a changed value is taken', steady(first, grown).value === grown);
check('a value gone is taken', steady(first, null).value === null);
const chart = activityView(null, first.value, 10, now);
check('the activity chart is kept across copies of the same days', activityView(chart, steady(first, structuredClone(kept)).value, 10, now) === chart);
check('the activity chart is worked out again when the days change', activityView(chart, steady(first, grown).value, 10, now) !== chart);

const JUMPS = [['America/Santiago', 2026, 8, 6], ['Africa/Cairo', 2026, 3, 24], ['America/Havana', 2026, 2, 8], ['Asia/Beirut', 2026, 2, 29], ['Atlantic/Azores', 2026, 2, 29]];
for (const [zone, y, m, d] of JUMPS) {
  process.env.TZ = zone;
  const every = {};
  for (let s = Date.UTC(y, m, d) / 1000 - 400 * 86400; s < Date.UTC(y, m, d) / 1000 + 2 * 86400; s += 900) every[String(s)] = [1, 0];
  const byMachine = { a: { claude: every } };
  const day = new Date(y, m, d, 9, 0).getTime(), before = new Date(y, m, d - 1, 23, 50).getTime(), later = new Date(y, m, d + 5, 12, 0).getTime();
  check(`${zone}, clocks jumping forward at midnight: each day gets the quarter hours of its own date`,
    [day, before, later].every(at => [1, 14, 371].every(count => same(dailyUsage(byMachine, at, count), dailyByDate(byMachine, at, count)))));
}
process.env.TZ = 'UTC';

process.exit(failed ? 1 : 0);
