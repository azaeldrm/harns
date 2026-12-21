import { promptName, pastTitle, pastSessions, pastCount, pastRows, pastListRows, displayTitle, filterPastRows, noteLinks, matchLinks, termKey, dayGroups, resumeArgv, parseListing, listingChanged, keepListing, sinceFor, PAST_FULL_MS, openKey, listProgram } from '../layouts/harns/mods/machine-sidebar/past-sessions.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const now = new Date(2026, 10, 23, 15, 0).getTime();
const hours = h => now - h * 3600000;
const local = [
  { a: 'claude', id: 'c1', title: 'Fix the tile cache', cwd: 'C:\\code\\trailhead', at: hours(1), path: 'C:\\Users\\me\\.claude\\projects\\x\\c1.jsonl' },
  { a: 'opencode', id: 'o1', title: 'Refactor sync', cwd: 'C:\\code\\trailhead', at: hours(100), path: 'db#o1' },
];
const hilltop = [
  { a: 'codex', id: 'x1', title: 'Elevation profile', cwd: '/srv/trailhead', at: hours(3), path: '/home/me/.codex/sessions/r-x1.jsonl' },
  { a: 'pi', id: 'p1', title: 'GPX importer tests', cwd: '/srv/trailhead', at: hours(20), path: '/home/me/.pi/agent/sessions/a/p1.jsonl' },
];
let kept = keepListing(null, null, local, now);
kept = keepListing(kept, 'hilltop', hilltop, now - 7200000);
const online = new Set(['@local', 'hilltop']);

check('every machine in one list, the last written first, tagged by machine',
  pastSessions(kept, online, new Set()).map(s => [s.id, s.machine]), [['c1', null], ['x1', 'hilltop'], ['p1', 'hilltop'], ['o1', null]]);
check('a machine that can\'t be reached keeps its sessions, offline',
  pastSessions(kept, new Set(['@local']), new Set()).filter(s => s.offline).map(s => [s.id, s.seen]), [['x1', now - 7200000], ['p1', now - 7200000]]);
check('sessions open as agents are left out, however their path is spelt',
  pastSessions(kept, online, new Set([openKey(null, 'c:/users/me/.claude/projects/x/c1.jsonl')])).map(s => s.id), ['x1', 'p1', 'o1']);
check('the same log on another machine stays', pastSessions(kept, online, new Set([openKey('hilltop', local[0].path)])).length, 4);
check('search looks in the title, folder, machine and harness, every word',
  ['tile', 'hilltop gpx', 'opencode', 'srv', 'nothing here'].map(q => pastSessions(kept, online, new Set(), q).map(s => s.id)),
  [['c1'], ['p1'], ['o1'], ['x1', 'p1'], []]);
check('grouped under the day each was last written',
  dayGroups(pastSessions(kept, online, new Set()), now).map(g => [g.label, g.items.map(s => s.id)]),
  [['Today', ['c1', 'x1']], ['Yesterday', ['p1']], ['This week', ['o1']]]);
check('older than a week is Earlier', dayGroups([{ at: hours(24 * 9) }], now).map(g => g.label), ['Earlier']);
check('each harness reopens with its own resume command, as the machine starts it', [
  resumeArgv(local[0], [{ key: 'claude', run: ['claude', '--model', 'opus'] }]),
  resumeArgv(hilltop[0], []),
  resumeArgv(hilltop[1], [{ key: 'pi', run: ['pi'] }]),
  resumeArgv(local[1], null),
], [['claude', '--model', 'opus', '--resume', 'c1'], ['codex', 'resume', 'x1'], ['pi', '--session', hilltop[1].path], ['opencode', '--session', 'o1']]);
check('a listing keeps only sessions it can reopen', parseListing(JSON.stringify([
  ...local, { a: 'cursor', id: 'z', cwd: '/', at: 1 }, { a: 'claude', id: 'n', at: 2 }, null,
])).map(s => s.id), ['c1', 'o1']);
check('output that isn\'t a list is no listing', [parseListing(''), parseListing('oops'), parseListing('{}')], [null, null, null]);
check('the lister runs from one line of plain characters', /^[\x20-\x7e]+$/.test(listProgram('aGVsbG8=')), true);

const M = 'hilltop-compute', DIR = '/srv/work/ripple', T0 = now - 5 * 3600000;
const term = (id, created, parent = null, state = 'live') => ({ address: `${M}/${id}`, created_ms: created, cwd: DIR, parent: parent && `${M}/${parent}`, state, title: id });
const orchestrator = term('t1', T0), kids = ['t2', 't3', 't4'].map((id, i) => term(id, T0 + (i + 1) * 60000, 't1'));
const grandkid = term('t5', T0 + 300000, 't2');
const plain = term('t9', T0 + 30000);
const terms = [orchestrator, ...kids, grandkid, plain];
let links = noteLinks(null, terms, now);
check('a live terminal another one started is written down with it, and that parent too',
  Object.entries(links).map(([k, r]) => [k.split('@')[0], r.parent?.split('@')[0] ?? null]).sort(),
  [[`${M}/t1`, null], [`${M}/t2`, `${M}/t1`], [`${M}/t3`, `${M}/t1`], [`${M}/t4`, `${M}/t1`], [`${M}/t5`, `${M}/t2`]]);
check('nothing new, nothing written', noteLinks(links, terms, now), null);
check('links older than 30 days go', Object.keys(noteLinks(links, [], T0 + 31 * 86400000) ?? {}).length, 0);

const log = (id, start, at, title = id) => ({ a: 'claude', id, title, cwd: DIR, start, at, path: `/home/me/.claude/projects/m/${id}.jsonl` });
const sessions = [
  log('orch', T0 + 2000, now - 7200000, 'Ripple orchestrator'),
  log('k2', T0 + 61000, now - 7300000, 'impl-ingest'), log('k3', T0 + 122000, now - 7400000, 'impl-main'),
  log('k4', T0 + 183000, now - 7500000, 'review-0130'), log('k5', T0 + 302000, now - 7600000, 'ingest-proxy'),
  log('other', T0 + 400000, now - 3600000, 'LLM Benchmark'),
  log('elsewhere', T0 + 1000, now - 9000000, 'Same time, other folder'),
];
sessions.at(-1).cwd = '/srv/other';
const keptM = keepListing(null, M, sessions, now);
links = matchLinks(links, keptM, { [termKey(kids[2])]: { path: sessions[3].path } });
const pathOf = t => links[termKey(t)].path.split('/').at(-1);
check('each terminal finds its session: the one the chat read, else the one that started in its folder soonest after it',
  [orchestrator, ...kids, grandkid].map(pathOf), ['orch.jsonl', 'k2.jsonl', 'k3.jsonl', 'k4.jsonl', 'k5.jsonl']);
check('found once, nothing more to write', matchLinks(links, keptM, {}), null);
check('a session that started long after its terminal isn\'t its', matchLinks(noteLinks(null, [term('a', now - 3 * 3600000), term('b', T0 - 600000, 'a')], now), keptM, {})?.[`${M}/b@${T0 - 600000}`]?.path ?? null, null);

const onlineM = new Set(['@local', M]);
const openOf = (...ts) => new Set(ts.map(t => openKey(M, links[termKey(t)].path)));
const shape = rows => rows.map(r => r.kind === 'group'
  ? [r.head?.title ?? `live:${r.live.title}`, r.kids.map(s => s.title), r.running, r.opened]
  : r.s.title);

const allClosed = [orchestrator, ...kids, grandkid].map(t => ({ ...t, state: 'gone' }));
check('parent closed with all of them: one group, its sub-agents (and theirs) under it',
  shape(pastRows(keptM, onlineM, new Set(), links, allClosed)),
  ['LLM Benchmark', ['Ripple orchestrator', ['impl-ingest', 'impl-main', 'review-0130', 'ingest-proxy'], 0, false], 'Same time, other folder']);
check('a group sits where its newest session was last written', pastRows(keptM, onlineM, new Set(), links, allClosed)[1].at, now - 7200000);

const twoClosed = [orchestrator, kids[2], grandkid, { ...kids[0], state: 'gone' }, { ...kids[1], state: 'gone' }];
const running = pastRows(keptM, onlineM, openOf(orchestrator, kids[2], grandkid), links, twoClosed);
check('two sub-agents closed, parent running: grouped under the running parent, titled from its session',
  shape(running), ['LLM Benchmark', ['live:Ripple orchestrator', ['impl-ingest', 'impl-main'], 2, false], 'Same time, other folder']);
check('the running parent is shown by its terminal', running[1].live.address, `${M}/t1`);

const oneLeft = [{ ...orchestrator, state: 'gone' }, kids[2], ...[kids[0], kids[1], grandkid].map(t => ({ ...t, state: 'gone' }))];
check('parent closed, one sub-agent still running: it stays out, and the group counts it',
  shape(pastRows(keptM, onlineM, openOf(kids[2]), links, oneLeft)),
  ['LLM Benchmark', ['Ripple orchestrator', ['impl-ingest', 'impl-main', 'ingest-proxy'], 1, false], 'Same time, other folder']);

check('a parent not kept leaves its sub-agents on their own',
  shape(pastRows(keepListing(null, M, sessions.filter(s => s.id !== 'orch'), now), onlineM, new Set(), links, allClosed)).filter(r => typeof r === 'string').length, 6);
check('searching a sub-agent opens its group to just the matches', shape(pastRows(keptM, onlineM, new Set(), links, allClosed, 'ingest')),
  [['Ripple orchestrator', ['impl-ingest', 'ingest-proxy'], 0, true]]);
check('searching the parent keeps its group whole and folded', shape(pastRows(keptM, onlineM, new Set(), links, allClosed, 'orchestrator')),
  [['Ripple orchestrator', ['impl-ingest', 'impl-main', 'review-0130', 'ingest-proxy'], 0, false]]);
check('without links every session stands alone', pastRows(keptM, onlineM, new Set(), {}, []).every(r => r.kind === 'session'), true);
check('rows fall under their days', dayGroups(pastRows(keptM, onlineM, new Set(), links, allClosed), now).map(g => [g.label, g.items.length]), [['Today', 3]]);

check('a first prompt becomes a name', [
  '<hc from="t32 r-jim-cramer-nvda">Report is ready</hc>', '<hc from="t32 r-jim-cramer-nvda">The report is lo…',
  '<hc from="t32 r-jim-cramer-…', 'Read and follow /opt/data/research/briefs/daily-cn.md', 'Read and follow /srv/x/.local/missions/qnn-252/brief.md and report.',
  'Read and follow the brief at C:\\work\\plans\\tiles.md', '/plan You are one of three independent reviewers.',
  '/plan Read and follow /srv/x/.local/briefs/past-names.md', '/res', '/home/me/shot.png What colour is this?', 'Read and follow the rules',
  '✳ [Skill] visual-revamp', '',
].map(promptName), [
  'Report is ready', 'The report is lo…', '', 'daily-cn', 'qnn-252', 'tiles', 'You are one of three independent reviewers.',
  'past-names', '/res', '/home/me/shot.png What colour is this?', 'Read and follow the rules', '[Skill] visual-revamp', '',
]);
const row = { a: 'agy', title: 'Worker Task For Health Pie', prompt: 'Read and follow /srv/b/health-pie.md', cwd: '/srv/work/harns' };
check('the terminal\'s name, else the harness\'s title, else the first prompt, else the folder', [
  pastTitle(row, 'w-health-pie'), pastTitle(row), pastTitle({ ...row, title: '' }), pastTitle({ ...row, title: '', prompt: '<hc from="t1' }),
], ['w-health-pie', 'Worker Task For Health Pie', 'health-pie', 'harns']);
check('a title that only echoes the instruction gives way to the brief\'s name',
  [pastTitle({ ...row, title: 'Read And Follow Brief' }), pastTitle({ ...row, title: 'Read And Follow Brief', prompt: '' })],
  ['health-pie', 'Read And Follow Brief']);

const named = (id, created, name, extra = {}) => ({ address: `${M}/${id}`, created_ms: created, cwd: DIR, state: 'live', name, program: { key: 'claude' }, ...extra });
const workers = [named('t20', T0, 'w-first'), named('t21', T0 + 1000, 'w-second'), named('t22', T0, 'build', { program: undefined }),
  named('t23', T0 + 9000000, 'w-renamed', { labels: { 'harns.title': 'My rename' } })];
let nlinks = noteLinks(null, workers, now);
check('agent terminals given a name are written down with it (a rename first), shells not',
  Object.values(nlinks).map(r => [r.name, r.a]), [['w-first', 'claude'], ['w-second', 'claude'], ['My rename', 'claude']]);
check('a name noted once isn\'t noted again', noteLinks(nlinks, workers, now), null);
check('named links outlast the others', [Object.keys(noteLinks(nlinks, [], T0 + 31 * 86400000) ?? nlinks).length,
  Object.keys(noteLinks(nlinks, [], T0 + 366 * 86400000)).length], [3, 0]);
const two = keepListing(null, M, [
  { a: 'codex', id: 'other', title: 'Not Claude', cwd: DIR, start: T0 + 100, at: now - 5000, path: '/l/other.jsonl' },
  log('first', T0 + 3000, now - 7000, 'Brief one'), log('second', T0 + 4000, now - 6000, 'Brief two'),
], now);
nlinks = matchLinks(nlinks, two, {});
const shownAs = q => pastSessions(two, new Set([M]), new Set(), q, nlinks).map(s => [s.id, s.title]);
check('terminals started together take their harness\'s sessions in order, and name them',
  shownAs(''), [['other', 'Not Claude'], ['second', 'w-second'], ['first', 'w-first']]);
check('a search finds a session by its name or the title it replaced', [shownAs('w-first'), shownAs('brief two')], [[['first', 'w-first']], [['second', 'w-second']]]);
const prompted = keepListing(null, M, [{ a: 'codex', id: 'p', title: 'Elevation', prompt: 'Add a gradient profile', cwd: DIR, at: now, path: '/l/p.jsonl' }], now);
check('and by its first prompt', pastSessions(prompted, new Set([M]), new Set(), 'gradient').map(s => s.title), ['Elevation']);

let delta = keepListing(null, M, [log('old', T0, hours(10), 'Old one'), log('mid', T0 + 1000, hours(5), 'Mid one')], now);
check('sinceFor returns the newest time while fresh, and 0 once PAST_FULL_MS has passed', [
  sinceFor(delta, M, now + 60000),
  sinceFor(delta, M, now + PAST_FULL_MS),
], [hours(5), 0]);
delta = keepListing(delta, M, [], now + 1000);
check('an empty delta keeps every prior session and preserves fullAt', [
  delta[M].items.map(s => s.id), delta[M].at, delta[M].fullAt,
], [['mid', 'old'], now + 1000, now]);
delta = keepListing(delta, M, [log('fresh', T0 + 2000, hours(1), 'Fresh'), log('mid', T0 + 1000, hours(2), 'Mid renamed')], now + 2000);
check('a delta upserts new and updated sessions while keeping older untouched ones',
  delta[M].items.map(s => [s.id, s.title]), [['fresh', 'Fresh'], ['mid', 'Mid renamed'], ['old', 'Old one']]);
delta = keepListing(delta, M, [log('fresh', T0 + 2000, hours(1), 'Fresh')], now + PAST_FULL_MS, true);
check('a full reconcile replaces the list and advances fullAt', [
  delta[M].items.map(s => s.id), delta[M].fullAt,
], [['fresh'], now + PAST_FULL_MS]);

const legacyLinks = {
  [`${M}/t1:${T0}`]: { m: M, cwd: DIR, created: T0, parent: null, path: '/l/p1.jsonl' },
  [`${M}/t2:${T0 + 1000}`]: { m: M, cwd: DIR, created: T0 + 1000, parent: `${M}/t1:${T0}`, path: '/l/p2.jsonl' },
  [`${M}/t2@${T0 + 1000}`]: { m: M, cwd: DIR, created: T0 + 1000, parent: `${M}/t1@${T0}`, a: 'claude', name: 'm-site-design' },
};
const migrated = noteLinks(legacyLinks, [], now);
check('noteLinks normalizes legacy : keys and merges duplicate : and @ entries without losing path or name',
  Object.keys(migrated).sort(), [`${M}/t1@${T0}`, `${M}/t2@${T0 + 1000}`]);
check('merged entry keeps both the canonical name and the legacy path, with parent normalized to @',
  migrated[`${M}/t2@${T0 + 1000}`],
  { m: M, cwd: DIR, created: T0 + 1000, parent: `${M}/t1@${T0}`, path: '/l/p2.jsonl', a: 'claude', name: 'm-site-design' });
check('normalized links do not rewrite again on the next tick', noteLinks(migrated, [], now), null);

const unchanged = keepListing(null, M, [log('s1', T0, hours(2), 'Session one')], now);
check('listingChanged is false for empty or identical deltas and true for new, updated or full reads', [
  listingChanged(unchanged, M, [], false),
  listingChanged(unchanged, M, [log('s1', T0, hours(2), 'Session one')], false),
  listingChanged(unchanged, M, [log('s1', T0, hours(1), 'Session one')], false),
  listingChanged(unchanged, M, [log('s2', T0 + 1000, hours(1), 'Session two')], false),
  listingChanged(unchanged, M, [log('s1', T0, hours(2), 'Session one')], true),
], [false, false, true, true, true]);

const groupedAll = pastRows(keptM, onlineM, new Set(), links, allClosed);
check('filterPastRows matches pastRows with query without rebuilding groups',
  shape(filterPastRows(groupedAll, 'ingest')),
  shape(pastRows(keptM, onlineM, new Set(), links, allClosed, 'ingest')));

check('pastCount matches pastSessions length with and without open logs', [
  pastCount(kept, new Set()),
  pastCount(kept, new Set([openKey(null, 'c:/users/me/.claude/projects/x/c1.jsonl')])),
], [4, 3]);

const lazyAll = pastListRows(keptM, onlineM, new Set(), links, allClosed);
const lazyShape = rows => rows.map(r => r.kind === 'group'
  ? [r.head ? displayTitle(r.head) : `live:${r.live.title}`, r.kids.map(displayTitle), r.running, r.opened]
  : displayTitle(r.s));
check('pastListRows with displayTitle and filterPastRows matches pastRows identically', [
  lazyShape(lazyAll),
  lazyShape(filterPastRows(lazyAll, 'ingest')),
], [
  shape(groupedAll),
  shape(pastRows(keptM, onlineM, new Set(), links, allClosed, 'ingest')),
]);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
