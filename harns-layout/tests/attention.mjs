import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FOLDED_AGENTS, attentionAgents, foldedMembers, showFoldedAgents } from '../layouts/harns/mods/machine-sidebar/folded-agents.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const agent = (address, status) => ({ address, status });
const list = [
  agent('m/t1', 'blocked'), agent('m/t2', 'working'), agent('m/t3', 'done'),
  agent('m/t4', 'idle'), agent('m/t5', 'blocked'),
];

check('a folded machine shows only blocked and unseen done agents, in order',
  attentionAgents(list).map(a => a.address), ['m/t1', 'm/t3', 'm/t5']);
check('checking a done agent or answering a blocked one takes it out of the folded list',
  attentionAgents([agent('m/t3', 'idle'), agent('m/t1', 'working'), agent('m/t5', 'done')]).map(a => a.address), ['m/t5']);
check('nothing to attend to shows nothing', attentionAgents([agent('m/t2', 'working'), agent('m/t4', 'idle')]), []);
check('folded attention is on unless the sidebar setting turns it off',
  [showFoldedAgents(undefined), showFoldedAgents(null), showFoldedAgents(true), showFoldedAgents(false), FOLDED_AGENTS],
  [true, true, true, false, 'harness.folded-agents']);
check('foldedMembers keeps attention agents and the currently selected agent, dropping it when unselected',
  [
    foldedMembers(list, 'm/t4', true).map(a => a.address),
    foldedMembers(list, 'm/t1', true).map(a => a.address),
    foldedMembers(list, null, true).map(a => a.address),
    foldedMembers(list, 'm/t4', false).map(a => a.address),
  ],
  [['m/t1', 'm/t3', 'm/t4', 'm/t5'], ['m/t1', 'm/t3', 'm/t5'], ['m/t1', 'm/t3', 'm/t5'], ['m/t4']]);

/** Stages machine-sidebar/main.js with stubbed gpui/herdr globals to verify fold state across selection changes. */
const sidebarDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'layouts', 'harns', 'mods', 'machine-sidebar');
const dir = mkdtempSync(join(tmpdir(), 'harns-sidebar-fold-'));
try {
  const pkg = (name, source) => {
    mkdirSync(join(dir, 'node_modules', name), { recursive: true });
    writeFileSync(join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, type: 'module', main: 'index.js' }));
    writeFileSync(join(dir, 'node_modules', name, 'index.js'), source);
  };
  writeFileSync(join(dir, 'element.js'), `export const el = () => new Proxy(function () {}, {
    get: (_t, k) => k === 'then' ? undefined : k === 'when' ? (c, f) => (c ? f(el()) : el()) : () => el(),
    apply: () => el(),
  });`);
  pkg('gpui-kit', `import { el } from '../../element.js';
export const div = () => el(), svg = () => el(), image = () => el(); export class View {}`);
  pkg('gpui-base', `import { el } from '../../element.js';
export const v_flex = () => el(), h_flex = () => el(), Input = { new: () => el() }, InputState = { new: () => ({ on() {}, focus() {}, value: () => '' }) };
export const Popup = { new: () => el() }, Textarea = { new: () => el() }, TextareaState = { new: () => ({ on() {}, value: () => '' }) };
export const ScrollHandle = { new: () => ({ offset: () => ({ y: 0 }), content_size: () => ({ height: 0 }), viewport_size: () => ({ height: 600 }), scroll_to_item() {} }) };
export const VirtualListScrollHandle = { new: () => ({ offset: () => ({ y: 0 }), viewport_size: () => ({ height: 600 }), scroll_to_item() {} }) };
export const v_virtual_list = () => el();`);
  pkg('herdr', `export const machines = () => globalThis.sb.machines;
export const agents = () => globalThis.sb.agents;
export const terminals = () => globalThis.sb.terminals;
export const panes = () => globalThis.sb.panes;
export const focused = () => globalThis.sb.focused;
export const spaces = () => globalThis.sb.spaces;
export const run = (cmd, args) => globalThis.sb.ran.push([cmd, args]);
export const shared = k => globalThis.sb.shared[k] ?? null;
export const setShared = (k, v) => { globalThis.sb.shared[k] = v; };
export const setAgentOrder = () => {}, nextCommand = () => new Promise(() => {}), openOverlay = () => {}, closeOverlay = () => {};
export const props = () => ({}), layout = () => ({ id: 'root', children: [{ id: 'sidebar', size: { px: 340 } }] });
export const hc = async () => ({ code: 0, stdout: '{}' }), notify = () => {}, home = () => '/home/amber';
export const exec = async () => ({ code: 0, stdout: '', stderr: '' }), pickFolder = async () => null;
export const knownAgents = async () => [], appHome = () => '${dir.replace(/\\/g, '\\\\')}', settings = () => ({ zoom: 1 }), checking = () => false;
export const readTextFile = async () => '', window = () => ({ width: 1400, height: 900 });
export const theme = () => new Proxy({}, { get: () => '#888888' });`);
  cpSync(sidebarDir, join(dir, 'mod'), { recursive: true });
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
  globalThis.sb = {
    shared: {},
    ran: [],
    machines: [{ name: null, layout: 'ready' }, { name: 'hilltop', layout: 'ready' }],
    spaces: [
      { id: 'sp1', machine: null, folder: '/srv/work/ripple', active: true, tabs: [{ id: 'tb1' }] },
      { id: 'sp2', machine: 'hilltop', folder: '/srv/work/ripple', active: false, tabs: [{ id: 'hilltop/tb1' }, { id: 'hilltop/tb2' }] },
    ],
    panes: [
      { pane: 'p1', tab: 'tb1', terminal: 't1', cwd: '/srv/work/ripple', focused: true },
      { pane: 'hilltop/p1', tab: 'hilltop/tb1', terminal: 'hilltop/t1', cwd: '/srv/work/ripple', focused: false },
      { pane: 'hilltop/p2', tab: 'hilltop/tb2', terminal: 'hilltop/t2', cwd: '/srv/work/ripple', focused: false },
    ],
    terminals: [
      { address: 't1', state: 'live', cwd: '/srv/work/ripple', program: { name: 'Claude Code', key: 'claude' } },
      { address: 'hilltop/t1', state: 'live', cwd: '/srv/work/ripple', program: { name: 'Antigravity', key: 'agy' } },
      { address: 'hilltop/t2', state: 'live', cwd: '/srv/work/ripple', program: { name: 'Codex', key: 'codex' } },
      { address: 'hilltop/sub1', state: 'live', parent: 'hilltop/t1', cwd: '/srv/work/ripple', status: 'working', report: { app: 'antigravity' }, program: { name: 'Antigravity', key: 'agy' } },
    ],
    agents: [
      { address: 't1', pane: 'p1', space: 'sp1', tab: 'tb1', status: 'idle', focused: true, program: { name: 'Claude Code', key: 'claude' } },
      { address: 'hilltop/t1', pane: 'hilltop/p1', space: 'sp2', tab: 'hilltop/tb1', status: 'blocked', focused: false, program: { name: 'Antigravity', key: 'agy' } },
      { address: 'hilltop/t2', pane: 'hilltop/p2', space: 'sp2', tab: 'hilltop/tb2', status: 'idle', focused: false, program: { name: 'Codex', key: 'codex' } },
    ],
    focused: { pane: 'p1', tab: 'tb1', space: 'sp1', agent: 't1', terminal: 't1' },
  };
  const { default: Agents } = await import(pathToFileURL(join(dir, 'mod', 'main.js')).href);
  const cx = { notify() {}, timer: { every() {}, after: () => ({ cancel() {} }) }, spawn() {} };
  const view = new Agents();
  view.init({}, cx);
  let lastRows = [];
  const origScrollArea = view.scrollArea.bind(view);
  view.scrollArea = (t, rows) => { lastRows = rows.filter(r => r.address).map(r => r.address); return origScrollArea(t, rows); };
  view.folded.add('machine-hilltop');
  view.folded.add('hilltop/t1');
  view.render(cx);
  check('a folded machine shows only pending agents when none of its agents are focused',
    lastRows, ['t1', 'hilltop/t1']);

  globalThis.sb.agents = globalThis.sb.agents.map(a => ({ ...a, focused: a.address === 'hilltop/t2' }));
  globalThis.sb.focused = { pane: 'hilltop/p2', tab: 'hilltop/tb2', space: 'sp2', agent: 'hilltop/t2', terminal: 'hilltop/t2' };
  view.render(cx);
  check('Alt+Up/Down moving into a folded machine keeps its dropdown closed and shows the active session alongside pending ones',
    [view.folded.has('machine-hilltop'), lastRows], [true, ['t1', 'hilltop/t1', 'hilltop/t2']]);

  globalThis.sb.agents = globalThis.sb.agents.map(a => ({ ...a, focused: a.address === 't1' }));
  globalThis.sb.focused = { pane: 'p1', tab: 'tb1', space: 'sp1', agent: 't1', terminal: 't1' };
  view.render(cx);
  check('moving away from an idle agent in a folded machine hides it again while keeping pending ones',
    [view.folded.has('machine-hilltop'), lastRows], [true, ['t1', 'hilltop/t1']]);

  view.jumpSearch({ address: 'hilltop/sub1', isSub: true, pane: null });
  globalThis.sb.agents = globalThis.sb.agents.map(a => ({ ...a, focused: a.address === 'hilltop/t1' }));
  globalThis.sb.focused = { pane: 'hilltop/p1', tab: 'hilltop/tb1', space: 'sp2', agent: 'hilltop/t1', terminal: 'hilltop/t1', shown: 'hilltop/sub1' };
  view.render(cx);
  check('jumping from agent search to a sub-agent keeps both dropdowns closed while showing the active sub-agent',
    [view.folded.has('machine-hilltop'), view.folded.has('hilltop/t1'), lastRows], [true, true, ['t1', 'hilltop/t1', 'hilltop/sub1']]);

  storage.set('pins', JSON.stringify(['t1']));
  view.folded.add('pinned');
  view.render(cx);
  globalThis.sb.agents = globalThis.sb.agents.map(a => ({ ...a, focused: a.address === 't1' }));
  globalThis.sb.focused = { pane: 'p1', tab: 'tb1', space: 'sp1', agent: 't1', terminal: 't1' };
  view.render(cx);
  check('selecting a pinned agent keeps a folded Pinned group closed while showing the active pinned session',
    [view.folded.has('pinned'), lastRows], [true, ['t1', 'hilltop/t1']]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
