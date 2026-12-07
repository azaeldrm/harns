import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const here = path => fileURLToPath(new URL(path, import.meta.url));

/** working.js on a herdr whose pictures have `sprite()` or not: its elements note each call made on them. */
const onHerdr = async sprite => {
  const dir = mkdtempSync(join(tmpdir(), 'working-test-'));
  const kit = join(dir, 'node_modules', 'gpui-kit');
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, 'package.json'), '{"name":"gpui-kit","type":"module","main":"index.js"}');
  writeFileSync(join(kit, 'index.js'), `export const el = (kind, src) => { const calls = []; const e = new Proxy({ kind, src, calls }, {
  get: (t, k) => k in t ? t[k] : k === 'sprite' && !(kind === 'image' && ${sprite}) ? undefined : (...args) => { calls.push([k, ...args]); return e; } });
return e; };
export const div = () => el('div'), svg = src => el('svg', src), image = src => el('image', src);`);
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  for (const file of ['working.js', 'sprites.js']) cpSync(here(`../src/shared/${file}`), join(dir, file));
  const load = file => import(pathToFileURL(join(dir, file)).href);
  const loaded = { ...await load('working.js'), ...await load('node_modules/gpui-kit/index.js') };
  rmSync(dir, { recursive: true, force: true });
  return loaded;
};
const called = (e, name) => e.calls.filter(c => c[0] === name).map(c => c.slice(1));
const native = await onHerdr(true), plain = await onHerdr(false);

const themes = readdirSync(here('../layouts/harns/themes')).map(f => JSON.parse(readFileSync(here(`../layouts/harns/themes/${f}`), 'utf8')).colors);
check("there's a ring in every colour harns's themes show work in", [...native.RING_COLORS].sort(), [...new Set(themes.map(c => c.working.toLowerCase()))].sort());
check('and the veil is in the background they share', [...new Set(themes.map(c => c.background.toLowerCase()))], [native.VEIL_COLOR]);

/** An animated WebP's canvas size, loop length in ms and fewest ms a frame shows. */
const animation = file => {
  const b = readFileSync(here(`../src/shared/working/${file}`));
  const delays = [];
  for (let at = 12; at + 8 <= b.length;) {
    const length = b.readUInt32LE(at + 4);
    if (b.toString('ascii', at, at + 4) === 'ANMF') delays.push(b.readUIntLE(at + 20, 3));
    at += 8 + length + (length & 1);
  }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1, delays.reduce((a, d) => a + d, 0), Math.min(...delays)];
};
check('a ring turns once in 900 ms, 30 frames a second', native.RING_COLORS.map(c => animation(`ring-${c.slice(1)}.webp`)), native.RING_COLORS.map(() => [36, 36, 900, 33]));
check('the veil fades in and out in 1.6 s, in the shape it is shown at', animation('veil.webp'), [100, 5, 1600, 33]);
for (const mod of ['agent-chat', 'harns-tabs', 'machine-sidebar']) {
  check(`${mod} carries them`, ['veil.webp', ...native.RING_COLORS.map(c => `ring-${c.slice(1)}.webp`)].filter(f => !existsSync(here(`../layouts/harns/mods/${mod}/working/${f}`))), []);
}

{
  const ring = native.ring('harns-tabs', '#F8C55E', 15, () => native.svg('spinner.svg'));
  const [[picture]] = called(ring, 'child');
  check('with sprite(), a ring is the clip in its colour', [picture.src, called(picture, 'sprite').length, called(ring, 'size')], ['mods/harns-tabs/working/ring-f8c55e.webp', 1, [[15]]]);
  const other = native.ring('harns-tabs', '#123456', 15, () => native.svg('spinner.svg'));
  check("in a colour there's no clip of, herdr turns the svg", [other.kind, called(other, 'spin'), called(other, 'text_color')], ['svg', [[900]], [['#123456']]]);
  const old = plain.ring('harns-tabs', '#f8c55e', 15, () => plain.svg('spinner.svg'));
  check('as it does without sprite()', [old.kind, called(old, 'spin')], ['svg', [[900]]]);
}
{
  const line = native.pulsed('agent-chat', native.div(), '#080a0b');
  const [[veil]] = called(line, 'child');
  check('with sprite(), a veil fades over the text, which clips it', [veil.src, called(veil, 'sprite').length, called(line, 'loop').length, called(line, 'overflow_hidden').length], ['mods/agent-chat/working/veil.webp', 1, 0, 1]);
  const fades = [native.pulsed('agent-chat', native.div(), null), native.pulsed('agent-chat', native.div(), '#ffffff'), plain.pulsed('agent-chat', plain.div(), '#080a0b')];
  check('over a moving or another background, or without sprite(), the text fades itself', fades.map(e => [called(e, 'loop').length, called(e, 'child').length]), [[1, 0], [1, 0], [1, 0]]);
}
if (failed) { console.log(`${failed} failed`); process.exit(1); }
