import { ageChangesAt, bookRedraw, catchUpRedraw, nextDayAt, nextStats, STATS_LATE_MS, quotaResetAt, sameEntries, soonest, statsStaleAt, STATS_AGAIN_MS, STATS_FRESH_MS }
  from '../layouts/harns/mods/machine-sidebar/redraw.js';
import { age } from '../layouts/harns/mods/machine-sidebar/time.js';
import { pullRequests, AGAIN_MS } from '../layouts/harns/mods/harns-status/pull-request.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const since = 1_000_000_000_000;
const changes = elapsed => ageChangesAt(since, since + elapsed) - since;
check('under a minute: changes at the minute', changes(5000), MIN);
check('5m 30s: changes at 6m', changes(5 * MIN + 30000), 6 * MIN);
check('59m: changes at the hour', changes(59 * MIN + 1), HOUR);
check('3h 20m: changes at 4h', changes(3 * HOUR + 20 * MIN), 4 * HOUR);
check('2d 1h: changes at 3d', changes(2 * DAY + HOUR), 3 * DAY);
check('a time ahead of now: changes a minute after it', changes(-5000), MIN);
check('no time: nothing', ageChangesAt(undefined, since), null);
const agree = [5000, 5 * MIN + 30000, 59 * MIN + 1, 3 * HOUR + 20 * MIN, 2 * DAY + HOUR].every(e => {
  const at = ageChangesAt(since, since + e);
  return age(at - 1 - since) === age(e) && age(at - since) !== age(e);
});
check('age() reads the same up to that moment and differently at it', agree, true);

check('a fresh sample goes stale just past STATS_FRESH_MS', statsStaleAt({ at: 1000, cpu: 3 }), 1000 + STATS_FRESH_MS + 1);
check('an error or no sample never goes stale', [statsStaleAt({ error: 'x' }), statsStaleAt(undefined)], [null, null]);

const midnight = nextDayAt(new Date(2026, 11, 19, 15, 30).getTime());
check('the next day starts at local midnight', midnight, new Date(2026, 11, 20).getTime());

const usage = {
  Claude: { fiveHour: { used: 40, resetsAt: 2000 }, sevenDay: { used: 10, resetsAt: 9000 } },
  Codex: { fiveHour: { used: 5, resetsAt: 500 }, also: [{ name: 'GPT', fiveHour: { used: 1, resetsAt: 1500 } }] },
  Antigravity: { error: 'Not installed' },
};
check('the soonest quota reset still ahead, in ms', quotaResetAt(usage, 1000 * 1000), 1500 * 1000);
check('every reset past: none', quotaResetAt(usage, 10000 * 1000), null);
check('no usage yet: none', quotaResetAt(undefined, 0), null);

check('soonest skips the past and the missing', soonest([null, 5, 50, 20, undefined], 10), 20);
check('soonest of nothing ahead is null', soonest([1, 2], 10), null);

check('same entries in another order', sameEntries({ a: { p: 1 }, b: 2 }, { b: 2, a: { p: 1 } }), true);
check('a changed, added or dropped entry differs',
  [sameEntries({ a: 1 }, { a: 2 }), sameEntries({ a: 1 }, { a: 1, b: 1 }), sameEntries({ a: 1, b: 1 }, { a: 1 })], [false, false, false]);

const entry = (cpu, memory, at, gpu = ['g0, 10']) => ({ cpu, memory, gpu, at });
const first = nextStats({}, 'm', entry(10.2, 40.4, 1000));
check('a first sample is published', first, { m: entry(10.2, 40.4, 1000) });
check('the same whole percentages soon after: nothing to publish', nextStats(first, 'm', entry(10.4, 40.1, 2000)), null);
check('a whole percentage moves: published', nextStats(first, 'm', entry(11.6, 40.4, 2000))?.m.cpu, 11.6);
check('a GPU line moves: published', nextStats(first, 'm', entry(10.2, 40.4, 2000, ['g0, 55']))?.m.gpu, ['g0, 55']);
check('held still for STATS_AGAIN_MS: published again, fresh', nextStats(first, 'm', entry(10.2, 40.4, 1000 + STATS_AGAIN_MS))?.m.at, 1000 + STATS_AGAIN_MS);
check('no reading drops the entry, once', [nextStats(first, 'm', null), nextStats({}, 'm', null)], [{}, null]);
check('the very entry published: nothing, however late', nextStats(first, 'm', entry(10.2, 40.4, 1000), 1000 + 60000), null);
const late = entry(10.3, 40.2, 1000 + STATS_AGAIN_MS - 100);
check('a held-back sample waits while its probe is on time', nextStats(first, 'm', late, late.at + STATS_LATE_MS - 1), null);
check('a held-back sample goes out once the next probe is late', nextStats(first, 'm', late, late.at + STATS_LATE_MS)?.m.at, late.at);
const lastAt = nextStats(first, 'm', late, late.at + STATS_LATE_MS).m.at;
check('a probe hung after a held-back sample: unavailable 15 s after that sample, as before',
  statsStaleAt({ at: lastAt }), late.at + STATS_FRESH_MS + 1);
check('other machines are kept', nextStats({ x: entry(1, 1, 0) }, 'm', entry(2, 2, 0)), { x: entry(1, 1, 0), m: entry(2, 2, 0) });

const booked = [];
const fakeCx = { timer: { after: (ms, fn) => { const task = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } }; booked.push(task); return task; } } };
const view = {};
bookRedraw(view, fakeCx, 5000, 1000);
bookRedraw(view, fakeCx, 5000, 2000);
check('one booking per moment', booked.map(b => b.ms), [4000]);
bookRedraw(view, fakeCx, 3000, 2000);
check('a sooner moment replaces it', [booked[0].cancelled, booked[1].ms], [true, 1000]);
let notified = 0;
booked[1].fn({ notify: () => notified++ });
check('the booking redraws once and clears', [notified, view.redrawBooked], [1, null]);
bookRedraw(view, fakeCx, null, 2000);
check('nothing to wait for books nothing', [booked.length, view.redrawBooked], [2, null]);
bookRedraw(view, fakeCx, 1000, 2000);
check('a moment already past redraws at once', booked[2].ms, 0);

const sleeper = {};
const cxs = { notified: 0, timer: fakeCx.timer, notify() { this.notified++; } };
bookRedraw(sleeper, cxs, 60000, 0);
check('nothing due by the wall clock: no redraw', [catchUpRedraw(sleeper, cxs, 59999), cxs.notified, Boolean(sleeper.redrawBooked)], [false, 0, true]);
const held = sleeper.redrawBooked.task;
check('past due after a sleep: one redraw, the stale booking dropped',
  [catchUpRedraw(sleeper, cxs, 3600000), cxs.notified, held.cancelled, sleeper.redrawBooked], [true, 1, true, null]);
check('nothing booked: no redraw', [catchUpRedraw(sleeper, cxs, 9e12), cxs.notified], [false, 1]);

let now = 0;
const reads = [];
const exec = (program, args, opts) => new Promise(resolve => reads.push({ opts, resolve }));
const prs = pullRequests(exec, () => now);
check('no folder or branch: no read', [prs.read(null, '', 'main'), reads.length], [null, 0]);
check('a first look starts the read and shows nothing yet', [prs.read(null, '/w', 'main'), reads.length, prs.nextReadAt(null, '/w', 'main')], [null, 1, null]);
check('one read at a time', [prs.read(null, '/x', 'dev'), reads.length], [null, 1]);
const woke = prs.landing();
now = 1000;
reads[0].resolve({ code: 0, stdout: JSON.stringify({ number: 7, title: 'Fix', url: 'u', state: 'OPEN' }) });
await woke;
check('its landing wakes the view, which shows it', prs.read(null, '/w', 'main'), { number: 7, title: 'Fix', url: 'u' });
check('the held-back branch is read then', [prs.read(null, '/x', 'dev'), reads.length], [null, 2]);
check('while a read is under way, no due time', prs.nextReadAt(null, '/w', 'main'), null);
const second = prs.landing();
reads[1].resolve({ code: 1, stdout: '' });
await second;
check('read again AGAIN_MS after it landed', prs.nextReadAt(null, '/w', 'main'), 1000 + AGAIN_MS + 1);
now = 1000 + AGAIN_MS + 1;
prs.read(null, '/w', 'main');
check('due: read again, the last answer shown meanwhile', [reads.length, prs.read(null, '/w', 'main')], [3, { number: 7, title: 'Fix', url: 'u' }]);

process.exit(failed ? 1 : 0);
