import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { orbsOn, workState, WORK_STATES } from '../layouts/harns/mods/machine-sidebar/orb-states.js';
import { resolvePreset, MODE_FRAMES } from '../../core/orbs/thinking-orbs/engine.es.js';
import { ORB_CLIPS } from '../src/shared/orb-clips.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const theme = name => JSON.parse(readFileSync(new URL(`../layouts/harns/themes/${name}.json`, import.meta.url), 'utf8')).colors;
const dots = (state, size) => {
  const { mode, speed, opts } = resolvePreset(state, size);
  return Math.max(...[0, 0.7, 1.9, 3.3].map(t => MODE_FRAMES[mode](size, t * speed, opts).dots.length));
};

check('orbs show in Monochrome only', [orbsOn(theme('harness')), orbsOn(theme('harness-color')), orbsOn(theme('harness-lively'))], [true, false, false]);
check('an agent keeps the same orb', workState('homelab/t8d'), workState('homelab/t8d'));
check('every agent gets one from the pool', ['t1', 'homelab/t2', 'x/y/z', '', undefined].every(a => WORK_STATES.includes(workState(a))), true);
check('agents spread over the whole pool', new Set(Array.from({ length: 60 }, (_, i) => workState(`m/t${i}`))).size, WORK_STATES.length);
check('needing you and idle keep their own states', WORK_STATES.includes('listening') || WORK_STATES.includes('shaping'), false);
check('the engine draws each clip harns renders', ['working', 'searching', 'solving', 'connecting', 'weaving', 'listening', 'breathing']
  .every(s => dots(s, 20) > 0) && dots('shaping', 64) > 0, true);
const shows = {
  'agent-chat': WORK_STATES.map(s => `${s}-20`),
  'machine-sidebar': [...WORK_STATES, 'listening', 'breathing'].map(s => `${s}-20`),
  'harns-chrome': ['listening-20'],
};
const carried = (m, file) => existsSync(new URL(`../layouts/harns/mods/${m}/orbs/${file}`, import.meta.url));
check('each mod showing orbs carries the engine\'s licence', Object.keys(shows).every(m => carried(m, 'LICENSE')), true);
const sheetSize = file => {
  const b = readFileSync(new URL(`../src/shared/orbs/${file}`, import.meta.url));
  if (b.toString('ascii', 12, 16) !== 'VP8L') return null;
  const bits = b.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
};
check('each clip is one sheet per row, laid out as orb-clips.js says', Object.entries(ORB_CLIPS).filter(([clip, c]) => {
  const side = Number(clip.split('-')[1]) * 2;
  const rows = Array.from({ length: c.rows }, (_, r) => JSON.stringify(sheetSize(`${clip}/${r}.webp`)));
  return rows.some(size => size !== JSON.stringify([c.cols * side, side])) || existsSync(new URL(`../src/shared/orbs/${clip}/${c.rows}.webp`, import.meta.url))
    || c.cols * c.rows < c.frames || c.cols * (c.rows - 1) >= c.frames;
}).map(([clip]) => clip), []);
check('every clip shown has a sheet', [...new Set(Object.values(shows).flat())].filter(c => !ORB_CLIPS[c]), []);
check('each mod carries a clip of every orb it shows',
  Object.entries(shows).flatMap(([m, clips]) => clips.filter(c => !carried(m, `${c}/${ORB_CLIPS[c].rows - 1}.webp`)).map(c => `${m}/${c}`)), []);

/** An animated WebP's canvas size and each frame's delay in ms, from its VP8X and ANMF chunks; null if it isn't one. */
const animation = file => {
  const b = readFileSync(new URL(`../src/shared/orbs/${file}`, import.meta.url));
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 16) !== 'WEBPVP8X' || !(b[20] & 0x02)) return null;
  const delays = [];
  for (let at = 12; at + 8 <= b.length;) {
    const length = b.readUInt32LE(at + 4);
    if (b.toString('ascii', at, at + 4) === 'ANMF') delays.push(b.readUIntLE(at + 20, 3));
    at += 8 + length + (length & 1);
  }
  return { size: [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], delays };
};
const plays = { ...shows, 'agent-chat': [...shows['agent-chat'], 'shaping-64'] };
const animated = [...new Set(Object.values(plays).flat())];
check('each clip is an animated WebP too, drawn at twice its size', animated.filter(c => {
  const side = Number(c.split('-')[1]) * 2;
  return JSON.stringify(animation(`${c}.webp`)?.size) !== JSON.stringify([side, side]);
}), []);
check('it plays at 60 frames a second, its delays adding up to its loop', animated.filter(c => {
  const { delays } = animation(`${c}.webp`);
  return delays.length < 2 || delays.some(d => d !== 16 && d !== 17) || delays.reduce((a, d) => a + d, 0) !== Math.round(delays.length * 1000 / 60);
}), []);
check('it has as many frames as its sheets', Object.keys(ORB_CLIPS).filter(c => animation(`${c}.webp`).delays.length !== ORB_CLIPS[c].frames), []);
check('each mod carries the animated WebP of every orb it shows',
  Object.entries(plays).flatMap(([m, clips]) => clips.filter(c => !carried(m, `${c}.webp`)).map(c => `${m}/${c}`)), []);

/** orbs.js as the sidebar carries it, on a herdr whose pictures have `sprite()` or not; `done` removes the copy. */
const orbsOnHerdr = async sprite => {
  const dir = mkdtempSync(join(tmpdir(), 'orbs-test-'));
  for (const [name, source] of [
    ['gpui-kit', `const el = (kind, src) => { const e = { kind, src, sprited: false };
for (const k of ['size', 'min_w', 'max_w', 'flex_none', 'overflow_hidden', 'child']) e[k] = () => e;
if (kind === 'image' && ${sprite}) e.sprite = () => { e.sprited = true; return e; };
return e; };
export const div = () => el('div'), image = src => el('image', src); export class View {}`],
    ['herdr', 'export const theme = () => ({});'],
  ]) {
    mkdirSync(join(dir, 'node_modules', name), { recursive: true });
    writeFileSync(join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, type: 'module', main: 'index.js' }));
    writeFileSync(join(dir, 'node_modules', name, 'index.js'), source);
  }
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  for (const file of ['orbs.js', 'orb-clips.js', 'orb-states.js', 'tones.js', 'measure.js']) {
    cpSync(fileURLToPath(new URL(`../layouts/harns/mods/machine-sidebar/${file}`, import.meta.url)), join(dir, file));
  }
  return { ...await import(pathToFileURL(join(dir, 'orbs.js')).href), done: () => rmSync(dir, { recursive: true, force: true }) };
};
const counting = () => { const cx = { made: 0, new: () => { cx.made++; return {}; } }; return cx; };
const native = await orbsOnHerdr(true), timed = await orbsOnHerdr(false);
{
  const cx = counting(), pool = new native.OrbPool(cx, 'machine-sidebar', 2).begin();
  const got = ['working', 'breathing', 'listening'].map(s => pool.orb(s));
  check('with sprite(), herdr plays each orb, however many', got.map(o => [o.src, o.sprited]),
    ['working', 'breathing', 'listening'].map(s => [`mods/machine-sidebar/orbs/${s}-20.webp`, true]));
  check('and no view is made to step one', [cx.made, pool.short, pool.grow(cx), cx.made], [0, false, false, 0]);
}
{
  const cx = counting(), pool = new timed.OrbPool(cx, 'machine-sidebar', 2).begin();
  const got = ['working', 'breathing', 'listening'].map(s => pool.orb(s));
  check('without it, the views made ahead show orbs, and one too many waits', [cx.made, got.map(o => o?.kind ?? null), pool.short], [2, ['div', 'div', null], true]);
  check('until the pool grows', [pool.grow(cx), cx.made, pool.begin().short], [true, 3, false]);
  check('and an animated picture stays an ordinary one', timed.played({ kind: 'logo' }), { kind: 'logo' });
}
native.done();
timed.done();

check("without sprite() Home's orb is drawn live, so agent-chat carries the engine and there's no sheet of it",
  [existsSync(new URL('../layouts/harns/mods/agent-chat/vendor/thinking-orbs/engine.es.js', import.meta.url)), existsSync(new URL('../src/shared/orbs/shaping-64', import.meta.url)), Boolean(ORB_CLIPS['shaping-64'])], [true, false, false]);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
