import { endOf, LINES, markedAt, moveGlide, pageOf, pressGlide, shiftAt } from '../layouts/harns/mods/agent-chat/paging.js';

let failed = 0;
const check = (name, ok, got = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const VIEW = 800;
const sum = sizes => sizes.reduce((a, b) => a + b, 0);

const chat = Array.from({ length: 60 }, (_, i) => [44, 180, 30, 420][i % 4]), tall = [60, 1900, 40, 2300, 60, 5000, 90];
/** Where herdr leaves a list centered on a row. */
const centered = (sizes, row) => sum(sizes.slice(0, row)) + sizes[row] / 2 - VIEW / 2;
for (const [name, sizes] of [['an ordinary chat', chat], ['replies taller than the screen', tall]]) {
  const end = endOf(sizes, VIEW), wrong = [];
  for (let at = 0; at <= end; at += 7) {
    const { row, sizes: marked } = markedAt(sizes, at, VIEW), top = sum(marked.slice(0, row + 1));
    if (centered(marked, row + 1) !== at || top <= at || sum(marked) !== sum(sizes) || marked.some(h => h < 0)) wrong.push(at);
  }
  check(`${name}: any place can be scrolled to exactly`, wrong.length === 0, wrong);
}
const end = endOf(chat, VIEW);
check('a chat that fits has nowhere to go', endOf([100, 200], VIEW) === 0 && moveGlide(pressGlide(null, 0, 0, LINES, 1, 0), 0, 16) === null);

/** The places of a glide of `kind`, a frame at a time, its key held for `held` ms and repeating every 25 after 250, as `heard` says. */
function glide(from, dir, held, heard = true, kind = LINES) {
  const places = [from];
  let g = pressGlide(null, from, end, kind, dir, 0);
  for (let now = 16, repeat = 250; g && now < 20000; now += 16) {
    for (; repeat <= Math.min(now, held); repeat += 25) g = pressGlide(g, g.at, end, kind, dir, repeat);
    if (now > held && heard) g.pressedAt = null;
    if ((g = moveGlide(g, end, now))) places.push(g.at);
  }
  return places;
}
const steps = places => places.slice(1).map((x, i) => Math.abs(x - places[i]));
const press = glide(2000, -1, 80), hold = glide(6000, -1, 2000);
check('a press goes up a few lines and arrives within 0.6 s', press.at(-1) === 1928 && press.length * 16 < 600, press);
check('a press starts at once', steps(press)[0] > 5, press);
check('a held key never stops on its way', steps(hold).slice(0, 120).every(s => s > 1), steps(hold).slice(0, 120));
check('a held key keeps an even pace', (s => Math.max(...s) - Math.min(...s) < 1)(steps(hold).slice(50, 120)), steps(hold).slice(50, 120));
check('a held key stops soon after it is let go', hold.length * 16 < 2000 + 700, hold.length * 16);
check('a held key whose release is missed stops too', glide(6000, -1, 500, false).length * 16 < 2000, glide(6000, -1, 500, false).length * 16);
check('a glide ends at the top', glide(300, -1, 2000).at(-1) === 0);
const up = moveGlide(pressGlide(null, 1000, end, LINES, -1, 0), end, 32), turned = pressGlide(up, up.at, end, LINES, 1, 40);
check('the other key turns a glide at once', turned.target === up.at + 72, turned);
const twice = pressGlide({ ...up, pressedAt: null }, up.at, end, LINES, -1, 120);
check('two quick presses go twice as far', twice.target === 1000 - 144, twice);
const PAGE = pageOf(VIEW), page = glide(4000, -1, 120, true, PAGE), pages = glide(end, -1, 1500, true, PAGE);
check('a page glides by a screen less what stays in sight', page.at(-1) === 4000 - 736 && page.length * 16 < 800, page);
check('a page never skips past something unseen in a frame', Math.max(...steps(page), ...steps(pages)) < VIEW / 4, steps(page));
check('a held page key goes on, faster than lines', steps(pages)[60] > 2 * steps(hold)[60], steps(pages));
check('a page stops at either end', glide(100, -1, 60, true, PAGE).at(-1) === 0 && glide(end - 10, 1, 60, true, PAGE).at(-1) === end);
const both = pressGlide(up, up.at, end, PAGE, -1, 40);
check('a page pressed while lines are held adds a page', both.target === up.target - 736 && both.kind === PAGE, both);

const rows = { keys: ['a', 'b', 'c', 'd'], sizes: [40, 40, 300, 100] };
check('a row above measured taller moves the place with it', shiftAt(rows, { ...rows, sizes: [240, 40, 300, 100] }, 150) === 200);
check('rows added above do too', shiftAt(rows, { keys: ['x', ...rows.keys], sizes: [70, ...rows.sizes] }, 150) === 70);
check('a row below, or on screen, moves nothing', shiftAt(rows, { ...rows, sizes: [40, 40, 500, 900] }, 150) === 0);
check('a row that is gone moves nothing', shiftAt(rows, { keys: ['a'], sizes: [40] }, 150) === 0);

process.exit(failed ? 1 : 0);
