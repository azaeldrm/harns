import { lead, lookups } from '../layouts/harns/mods/machine-sidebar/lookups.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const open = [
  { pane: 'p1', tab: 'a', terminal: 't1' },
  { pane: 'p2', tab: 'a', terminal: 't2', focused: true },
  { pane: 'p3', tab: 'a', terminal: 't3', program: { agent: true }, branch: 'feature' },
  { pane: 'p4', tab: 'b', terminal: 't4' },
  { pane: 'p5', tab: 'b', terminal: 't5', focused: true },
  { pane: 'p6', tab: 'c' },
];
const places = [{ id: 's1', branch: 'main', tabs: [{ id: 'a' }, { id: 'b' }] }, { id: 's2', tabs: [{ id: 'c' }] }];
const lists = lookups(open, places);

check("a tab is led by its agent's pane", lists.lead({ id: 'a' })?.pane, 'p3');
check('then by the focused one', lists.lead({ id: 'b' })?.pane, 'p5');
check('then by its first', lead({ id: 'b' }, open.filter(p => p.pane !== 'p5'))?.pane, 'p4');
check('a tab without terminals, or no tab, has none', [lists.lead({ id: 'c' }), lists.lead(undefined)], [null, null]);
check("an agent's tab is found in any space", [lists.tab({ tab: 'c' })?.id, lists.tab({ tab: 'gone' }) ?? null], ['c', null]);
check("its branch is its pane's, else its space's, else none",
  [lists.branch({ pane: 'p3', space: 's1' }), lists.branch({ pane: 'p4', space: 's1' }), lists.branch({ pane: 'p6', space: 's2' })], ['feature', 'main', null]);

let scans = 0;
const watched = new Proxy(open, { get: (list, key) => { if (key === 'filter') scans++; return Reflect.get(list, key); } });
const once = lookups(watched, places);
for (let i = 0; i < 24; i++) once.lead({ id: 'a' });
check("a tab's panes are gone through once, however many agents ask", scans, 1);

process.exit(failed ? 1 : 0);
