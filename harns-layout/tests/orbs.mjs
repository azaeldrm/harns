import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { orbsOn, workState, WORK_STATES } from '../layouts/harns/mods/machine-sidebar/orb-states.js';
import { withOmarchyColors } from '../layouts/harns/mods/machine-sidebar/tones.js';
import { OMARCHY_PALETTES } from './omarchy-palettes.mjs';
import { resolvePreset, MODE_FRAMES } from '../../core/orbs/thinking-orbs/engine.es.js';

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

check('of harns\'s own themes, orbs show in Monochrome only', [orbsOn(theme('harness')), orbsOn(theme('harness-color')), orbsOn(theme('harness-lively'))], [true, false, false]);
check('and in the Omarchy themes with a gray accent, harns-monochrome among them', Object.keys(OMARCHY_PALETTES).filter(name => orbsOn(withOmarchyColors(OMARCHY_PALETTES[name]))), ['harns-monochrome', 'vantablack', 'white']);
check('an agent keeps the same orb', workState('homelab/t8d'), workState('homelab/t8d'));
check('every agent gets a working orb state', ['t1', 'homelab/t2', 'x/y/z', '', undefined].every(a => WORK_STATES.includes(workState(a))), true);
check('agents use all working orb states', new Set(Array.from({ length: 60 }, (_, i) => workState(`m/t${i}`))).size, WORK_STATES.length);
check('needing you and idle keep their own states', WORK_STATES.includes('listening') || WORK_STATES.includes('shaping'), false);
check('the engine draws each clip harns renders', ['working', 'searching', 'solving', 'connecting', 'weaving', 'listening', 'breathing']
  .every(s => dots(s, 20) > 0) && dots('shaping', 64) > 0, true);
const shows = {
  'agent-chat': [...WORK_STATES.map(s => `${s}-20`), 'shaping-64'],
  'machine-sidebar': [...WORK_STATES, 'listening', 'breathing'].map(s => `${s}-20`),
  'harns-chrome': ['listening-20'],
};
const carried = (m, file) => existsSync(new URL(`../layouts/harns/mods/${m}/orbs/${file}`, import.meta.url));
check('each mod showing orbs carries the engine\'s licence', Object.keys(shows).every(m => carried(m, 'LICENSE')), true);
const stillSize = file => {
  const b = readFileSync(new URL(`../src/shared/orbs/${file}`, import.meta.url));
  if (b.toString('ascii', 12, 16) !== 'VP8L') return null;
  const bits = b.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
};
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
const clips = [...new Set(Object.values(shows).flat())];
check('each sprite is an animated WebP, drawn at twice its size', clips.filter(c => {
  const side = Number(c.split('-')[1]) * 2;
  return JSON.stringify(animation(`${c}.webp`)?.size) !== JSON.stringify([side, side]);
}), []);
check('it plays at 60 frames a second, its delays adding up to its loop', clips.filter(c => {
  const { delays } = animation(`${c}.webp`);
  return delays.length < 2 || delays.some(d => d !== 16 && d !== 17) || delays.reduce((a, d) => a + d, 0) !== Math.round(delays.length * 1000 / 60);
}), []);
check('each fallback is a still WebP drawn at twice its display size', clips.filter(c => {
  const side = Number(c.split('-')[1]) * 2;
  return JSON.stringify(stillSize(`${c}.still.webp`)) !== JSON.stringify([side, side]);
}), []);
check('each mod carries the animated and still image of every orb it shows',
  Object.entries(shows).flatMap(([mod, names]) => names.flatMap(name => [`${name}.webp`, `${name}.still.webp`]
    .filter(file => !carried(mod, file)).map(file => `${mod}/${file}`))), []);

/** Loads the packaged orb renderer with or without Herdr's native sprite API. */
const orbsOnHerdr = async sprite => {
  const dir = mkdtempSync(join(tmpdir(), 'orbs-test-'));
  const kit = join(dir, 'node_modules', 'gpui-kit');
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, 'package.json'), '{"name":"gpui-kit","type":"module","main":"index.js"}');
  writeFileSync(join(kit, 'index.js'), `export const image = src => {
  const el = { src, sprited: false };
  for (const method of ['size', 'min_w', 'flex_none']) el[method] = () => el;
  if (${sprite}) el.sprite = () => { el.sprited = true; return el; };
  return el;
};`);
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  for (const file of ['orbs.js', 'orb-states.js', 'tones.js', 'sprites.js']) {
    cpSync(fileURLToPath(new URL(`../layouts/harns/mods/agent-chat/${file}`, import.meta.url)), join(dir, file));
  }
  try {
    return (await import(pathToFileURL(join(dir, 'orbs.js')).href)).orb;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
for (const sprites of [true, false]) {
  const orb = await orbsOnHerdr(sprites);
  const images = [orb('machine-sidebar', 'working'), orb('agent-chat', 'shaping', 64)];
  const extension = sprites ? '.webp' : '.still.webp';
  check(sprites ? 'sprite builds play the animated orbs' : 'stock builds show still orbs',
    images.map(o => [o.src, o.sprited]),
    [[`mods/machine-sidebar/orbs/working-20${extension}`, sprites], [`mods/agent-chat/orbs/shaping-64${extension}`, sprites]]);
}

if (failed) { console.log(`${failed} failed`); process.exit(1); }
