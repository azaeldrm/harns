import { noteLinks, matchLinks, keepListing } from '../layouts/harns/mods/machine-sidebar/past-sessions.js';
import { keep, pastLinker, rowTerms, setKey, NOTE_EVERY } from '../layouts/harns/mods/machine-sidebar/past-cache.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const now0 = new Date(2026, 10, 23, 15, 0).getTime();
const M = 'homelab', DIR = '/srv/code/murmur', T0 = now0 - 5 * 3600000;
const term = (id, created, parent = null, extra = {}) =>
  ({ address: `${M}/${id}`, created_ms: created, cwd: DIR, parent: parent && `${M}/${parent}`, state: 'live', title: id, status: 'idle', turn: 1, ...extra });
const log = (id, start, at) => ({ a: 'claude', id, title: id, cwd: DIR, start, at, path: `/home/me/.claude/projects/m/${id}.jsonl` });

let terms = [term('t1', T0), term('t2', T0 + 60000, 't1'), term('t3', T0 + 120000, 't1'), term('t9', T0 + 30000)];
let kept = keepListing(null, M, [log('orch', T0 + 2000, now0 - 7200000), log('k2', T0 + 61000, now0 - 7300000)], now0);
let known = {};
let now = now0;

/** What the sidebar did before past-cache.js: noteLinks then matchLinks on every tick, null when neither changed anything. */
const plain = links => {
  const noted = noteLinks(links, terms, now), matched = matchLinks(noted ?? links, kept, known);
  return noted || matched ? matched ?? noted : null;
};
const calls = { note: 0, match: 0 };
const linker = pastLinker((...a) => { calls.note++; return noteLinks(...a); }, (...a) => { calls.match++; return matchLinks(...a); });
let before = null, after = null;
const tick = name => {
  const a = plain(before), b = linker(after, structuredClone(terms), kept, structuredClone(known), now);
  if (a) before = a;
  if (b) after = b;
  check(`${name}: the same links as noting and matching every tick`, after, before);
};

tick('first tick');
check('the first tick notes and matches', calls, { note: 1, match: 1 });
calls.note = calls.match = 0;
tick('the same terminals again');
now += 1000;
terms = terms.map(t => ({ ...t, status: 'working', turn: 2, title: `${t.title} *` }));
tick('only what the links never read changed');
check('nothing it reads changed: neither runs', calls, { note: 0, match: 0 });

known = { [`${M}/t3@${T0 + 120000}`]: { path: '/elsewhere/t3.jsonl', hint: 'a' } };
tick('the chat found a log');
check('a log found: matching runs, noting doesn\'t', calls, { note: 0, match: 1 });
known = { [`${M}/t3@${T0 + 120000}`]: { path: '/elsewhere/t3.jsonl', hint: 'b' } };
calls.match = 0;
tick('only a hint changed');
check('a hint alone runs nothing', calls.match, 0);

terms = [...terms, term('t4', T0 + 180000, 't1')];
kept = keepListing(kept, M, [log('k4', T0 + 182000, now0 - 7000000), ...kept[`${M}`].items], now);
tick('a new sub-agent and its session');
check('it found its session', after[`${M}/t4@${T0 + 180000}`]?.path?.split('/').at(-1), 'k4.jsonl');
calls.note = calls.match = 0;
kept = keepListing(kept, M, kept[M].items.map(s => ({ ...s, at: s.at + 1 })), now + 5000);
tick('the kept lists read again, only their times newer');
check('the same sessions read again: matching doesn\'t run', calls.match, 0);
now += NOTE_EVERY;
tick('a minute on');
check('noting runs again once a minute, for links that grew old', calls.note, 1);
now += 31 * 86400000;
terms = [];
tick('a month on, every terminal gone');
check('the old links went', Object.keys(after).length, 0);

const memo = keep(null, ['a', 1], () => ({ n: 1 }));
check('keep: the same keys keep the memo', keep(memo, ['a', 1], () => ({ n: 2 })) === memo, true);
check('keep: a changed key works it out again', keep(memo, ['a', 2], () => ({ n: 2 })).value, { n: 2 });
check('setKey ignores order', setKey(new Set(['b', 'a'])) === setKey(new Set(['a', 'b'])), true);
check('rowTerms leaves out what pastRows never reads, and closed terminals', rowTerms([term('x', 1, null, { status: 'working' }), term('y', 2, null, { state: 'gone' })]),
  rowTerms([term('x', 1, null, { status: 'idle', turn: 9 })]));
check('rowTerms sees a renamed terminal', rowTerms([term('x', 1)]) === rowTerms([term('x', 1, null, { labels: { 'harns.title': 'Named' } })]), false);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
