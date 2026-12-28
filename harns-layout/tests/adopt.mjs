import { spaceForTerminal, unspacedAgents } from '../layouts/harns/mods/machine-sidebar/adopt.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const ready = [
  { name: null, layout: 'ready' },
  { name: 'hilltop-compute', layout: 'ready' },
  { name: 'hilltop-gpu', layout: 'loading' },
  { name: 'hilltop-off', layout: 'unavailable' },
];

const places = [
  { id: 'sp-local', machine: null, folder: '/srv/work/local', active: true, tabs: [{ id: 'tb-local' }] },
  { id: 'hilltop-compute/sp-main', machine: 'hilltop-compute', folder: '/srv/work/home', active: true, tabs: [{ id: 'tb-1' }] },
  { id: 'hilltop-compute/sp-ripple', machine: 'hilltop-compute', folder: '/srv/work/ripple', active: false, tabs: [{ id: 'tb-2' }] },
];

const open = [
  { tab: 'tb-2', cwd: '/srv/work/ripple' },
];

const all = [
  { address: 'hilltop-compute/t1', state: 'live', parent: null, created_ms: 100, cwd: '/srv/work/ripple/', report: { app: 'claude-code' }, labels: { 'herdr.seen': '2' } },
  { address: 'hilltop-compute/t2', state: 'live', parent: null, created_ms: 200, cwd: '/srv/work/other', argv: ['/home/amber/.local/bin/claude', '--permission-mode', 'auto'], labels: {} },
  { address: 't3', state: 'live', parent: null, created_ms: 300, cwd: '/srv/work/any', program: { key: 'pi' }, labels: {} },
  { address: 'hilltop-compute/t4', state: 'live', parent: 'hilltop-compute/t1', created_ms: 400, report: { app: 'claude-code' }, labels: {} },
  { address: 'hilltop-compute/t5', state: 'live', parent: null, created_ms: 500, report: { app: 'codex' }, labels: {} },
  { address: 'hilltop-compute/t6', state: 'live', parent: null, created_ms: 600, report: { app: 'claude-code' }, labels: { 'herdr.space': 'sp-main' } },
  { address: 'hilltop-compute/t7', state: 'finished', parent: null, created_ms: 700, report: { app: 'claude-code' }, labels: {} },
  { address: 'hilltop-compute/t8', state: 'live', parent: null, created_ms: 800, argv: ['hc', 'machine', 'login', 'hilltop'], program: { key: 'program' }, labels: {} },
  { address: 'hilltop-gpu/t9', state: 'live', parent: null, created_ms: 900, report: { app: 'claude-code' }, labels: {} },
  { address: 'hilltop-off/t10', state: 'live', parent: null, created_ms: 1000, report: { app: 'claude-code' }, labels: {} },
];

const listed = [{ address: 'hilltop-compute/t5' }];

check(
  'adopts only live top-level unspaced agents on ready machines into bare space ids',
  unspacedAgents(all, listed, places, open, ready, () => 'deadbeef'),
  [
    { address: 'hilltop-compute/t1', key: 'hilltop-compute/t1@100', space: 'sp-ripple' },
    { address: 'hilltop-compute/t2', key: 'hilltop-compute/t2@200', space: 'sp-main' },
    { address: 't3', key: 't3@300', space: 'sp-local' },
  ],
);

const labelFallback = [
  { address: 'hilltop-compute/a1', state: 'live', parent: null, created_ms: 10, labels: { 'herdr.space': 'sp-old' } },
  { address: 'hilltop-compute/a2', state: 'live', parent: null, created_ms: 50, labels: { 'herdr.space': 'sp-new' } },
  { address: 'hilltop-compute/a3', state: 'live', parent: null, created_ms: 90, report: { app: 'codex' }, labels: {} },
];
check(
  'falls back to newest labeled terminal space when spaces() has none for that machine',
  spaceForTerminal('hilltop-compute', '/srv/work/ripple', [], [], labelFallback, () => 'unused'),
  'sp-new',
);

let seq = 0;
const emptyMachineTerms = [
  { address: 'hilltop-compute/e1', state: 'live', parent: null, created_ms: 1, report: { app: 'claude-code' }, labels: {} },
  { address: 'hilltop-compute/e2', state: 'live', parent: null, created_ms: 2, report: { app: 'codex' }, labels: {} },
];
check(
  'generates one shared space id when an empty ready machine has multiple unspaced agents',
  unspacedAgents(emptyMachineTerms, [], [], [], [{ name: 'hilltop-compute', layout: 'ready' }], () => `gen${++seq}`),
  [
    { address: 'hilltop-compute/e1', key: 'hilltop-compute/e1@1', space: 'spgen1' },
    { address: 'hilltop-compute/e2', key: 'hilltop-compute/e2@2', space: 'spgen1' },
  ],
);

process.exit(failed ? 1 : 0);
