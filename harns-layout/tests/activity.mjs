import { ACTIVITY_DAYS, MOST_WEEKS, activityWeeks, dayTotal, keepActivity, weeksThatFit, yearTotal } from '../layouts/harns/mods/machine-sidebar/activity.js';
import { dayKey } from '../layouts/harns/mods/machine-sidebar/token-usage.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`); if (!ok) failed++; };

const now = new Date(2026, 11, 9, 15, 0).getTime();
const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate() - n); return d.getTime(); };
const slot = ms => String(Math.floor(ms / 900000) * 900);
const hours = { pc: { claude: { [slot(now)]: [100, 9], [slot(daysAgo(2))]: [40, 0] } }, server: { codex: { [slot(now)]: [50, 0], [slot(daysAgo(60))]: [7, 0] } } };

const kept = keepActivity(null, hours, now);
check('a reading keeps every machine and harness together, per day', dayTotal(kept[dayKey(now)]) === 150 && dayTotal(kept[dayKey(daysAgo(2))]) === 40, JSON.stringify(kept));
check('days past two weeks are kept, as far back as the reading asks', ACTIVITY_DAYS === MOST_WEEKS * 7 && dayTotal(kept[dayKey(daysAgo(60))]) === 7, JSON.stringify(kept));
check('nothing new gives the same object back', keepActivity(kept, hours, now) === kept);

const deleted = { pc: { claude: { [slot(now)]: [100, 9] } } };
const later = keepActivity(kept, deleted, now);
check('a day whose log was deleted keeps what was read before', later === kept && dayTotal(later[dayKey(daysAgo(2))]) === 40, JSON.stringify(later));

const grown = keepActivity(kept, { pc: { claude: { [slot(now)]: [400, 0] } } }, now);
check('a machine read higher than kept takes its new total, the others kept', dayTotal(grown[dayKey(now)]) === 450 && grown !== kept);

const a100 = { a: { claude: { [slot(now)]: [100, 0] } }, b: { codex: { [slot(now)]: [100, 0] } } };
const both = keepActivity(null, a100, now);
const afterLoss = keepActivity(both, { b: { codex: { [slot(now)]: [150, 0] } } }, now);
check('one machine losing its logs doesn’t hide another one growing', dayTotal(afterLoss[dayKey(now)]) === 250, JSON.stringify(afterLoss[dayKey(now)]));
const legacy = keepActivity({ [dayKey(now)]: 300 }, { b: { codex: { [slot(now)]: [120, 0] } } }, now);
check('a total kept before days were per machine is kept beside them, not added twice', dayTotal(legacy[dayKey(now)]) === 300 && dayTotal({ '': 300, b: 120, c: 250 }) === 370, JSON.stringify(legacy[dayKey(now)]));
const old = keepActivity({ [dayKey(daysAgo(400))]: 5, [dayKey(daysAgo(3))]: 6 }, null, now);
check('days older than a reading reaches are dropped', !(dayKey(daysAgo(400)) in old) && dayTotal(old[dayKey(daysAgo(3))]) === 6, JSON.stringify(old));

const chart = activityWeeks({ [dayKey(now)]: 400, [dayKey(daysAgo(1))]: 300, [dayKey(daysAgo(2))]: 200, [dayKey(daysAgo(3))]: 100, [dayKey(daysAgo(200))]: 999 }, 19, now);
const today = new Date(now).getDay();
check('the weeks asked for, of seven days each', chart.weeks.length === 19 && chart.weeks.every(w => w.length === 7));
check('each week starts on a Sunday', chart.weeks.every(w => new Date(w[0].start).getDay() === 0));
check('today sits on its weekday in the last week, and the days after it are empty',
  chart.weeks.at(-1)[today]?.key === dayKey(now) && chart.weeks.at(-1).slice(today + 1).every(d => d === null));
const levels = [3, 2, 1, 0].map(n => chart.weeks.flat().find(d => d?.key === dayKey(daysAgo(n)))?.level);
check('busier days step up through four levels by quartile', JSON.stringify(levels) === '[1,2,3,4]', JSON.stringify(levels));
check('a day without use is level 0', chart.weeks[0][0].level === 0 && chart.weeks[0][0].tokens === 0);
check('the total counts only the days shown', chart.total === 1000, String(chart.total));
check('nothing kept draws empty weeks', activityWeeks(null, 21, now).total === 0);

check('the default sidebar (302 px inside its sides and divider) fits 27 weeks of 8 px squares 3 px apart', weeksThatFit(302, 8, 3) === 27, String(weeksThatFit(302, 8, 3)));
check('a wide sidebar stops at a year', weeksThatFit(2000, 8, 3) === MOST_WEEKS);
check('a narrow one still shows four weeks', weeksThatFit(20, 8, 3) === 4);
check('the year total counts from 1 January only', yearTotal({ '2025-12-31': 9, '2026-01-01': 5, '2026-06-30': 7 }, now) === 12);
check('nothing kept: no tokens this year', yearTotal(null, now) === 0);

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll activity tests passed.');
