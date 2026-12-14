import { existsSync, readdirSync, readFileSync } from 'fs';
import { family, monochrome, alertColors, rangeColor, rangeCalm, remainingColor, brightest, seriesColor, backdropAccents, brandIcons, calmColor, difference, logoEnds, THEME_MARKS, themeMarks, withOmarchyColors } from '../layouts/harns/mods/machine-sidebar/tones.js';
import { COLOR_THEMES, OMARCHY_THEME } from '../layouts/harns/mods/harns-chrome/harns-colors.js';
import { OMARCHY_PALETTES } from './omarchy-palettes.mjs';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const theme = name => JSON.parse(readFileSync(new URL(`../layouts/harns/themes/${name}.json`, import.meta.url), 'utf8')).colors;
const harns = theme('harness-color'), mono = theme('harness'), lively = theme('harness-lively');
const gray = c => { const n = parseInt(c.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b) <= 12; };

check('each bundled colour choice has its theme file',
  Object.values(COLOR_THEMES).filter(name => name !== OMARCHY_THEME).map(name => Boolean(theme(name).accent)),
  [true, true, true]);
check('the logo theme is the harns family', family(harns), 'harns');
check('the gray theme is monochrome', [family(mono), monochrome(mono)], ['mono', true]);
check('the Lively theme is Lively', family(lively), 'lively');
check('a herdr theme counts as Lively, so mods outside harns keep their colours', family({ accent: '#a7b4c6' }), 'lively');

check('Monochrome is gray but for needing you (red) and done (green)', Object.entries(mono).filter(([, c]) => !gray(c)).map(([k]) => k), ['blocked', 'done']);
check('Monochrome needing you is red and done is green', [mono.blocked, mono.done], ['#d88179', '#6cc48a']);
check('Monochrome warnings and calm bars, chart series and backdrop are grays',
  [alertColors(mono).warn, alertColors(mono).healthy, ...[0, 1, 2, 3].map(i => seriesColor(mono, '#d97757', i)), ...backdropAccents(mono)].every(gray), true);
check('a Monochrome bar is still gray at three quarters', gray(rangeColor(mono, 0.75)), true);
check('a Monochrome bar is gray up to 85%, then turns red', [0.5, 0.75, 0.85].map(s => gray(rangeColor(mono, s))).concat(gray(rangeColor(mono, 0.9))), [true, true, true, false]);
check("Monochrome's calm end is its whitest white", rangeColor(mono, 0.85), mono.working);
check('only Monochrome holds its alarm back', [rangeCalm(mono), rangeCalm(harns), rangeCalm(lively)], [0.85, 1, 1]);
check("the brightest mark is Monochrome's whitest, else the accent", [brightest(mono), brightest(harns), brightest(lively)], [mono.working, harns.accent, lively.accent]);

check('harns runs teal to orange', [rangeColor(harns, 0), rangeColor(harns, 1)], ['#5ccfcb', '#ffa422']);
check('Lively runs green to red', [rangeColor(lively, 0), rangeColor(lively, 1)], ['#6cc48a', '#d88179']);
check('Monochrome runs gray, turning red at the end', [rangeColor(mono, 0), rangeColor(mono, 1)], ['#9a9fa2', '#d88179']);
check('the range blends between stops', rangeColor(lively, 1 / 6), '#abb760');
check('out-of-range shares are clamped', [rangeColor(harns, -1), rangeColor(harns, 7)], ['#5ccfcb', '#ffa422']);
check('a left bar is white at full and red at the alarm, as Monochrome\'s range reads it', [remainingColor(mono, 100), remainingColor(mono, 0)], [mono.working, rangeColor(mono, 1)]);
check('a left bar keeps its white down to half, then runs to red by 10%', [remainingColor(mono, 60), remainingColor(mono, 50), gray(remainingColor(mono, 40)), remainingColor(mono, 10), remainingColor(mono, 5)], [mono.working, mono.working, false, rangeColor(mono, 1), rangeColor(mono, 1)]);
check('where the range is one scale, a left bar starts calm and ends at the alarm', [remainingColor(harns, 100), remainingColor(harns, 0), remainingColor(lively, 100), remainingColor(lively, 0)],
  [rangeColor(harns, 0), rangeColor(harns, 1), rangeColor(lively, 0), rangeColor(lively, 1)]);
check('left shares are clamped', [remainingColor(mono, -1), remainingColor(mono, 200)], [rangeColor(mono, 1), mono.working]);

check('Lively keeps each agent\'s own chart colour', seriesColor(lively, '#d97757', 0), '#d97757');
check('harns charts use the logo\'s panels', seriesColor(harns, '#d97757', 0), '#05b9c5');
const claude = { agent: true }, shell = { agent: false };
check('only Lively shows agent icons in their own colours', [brandIcons(harns, claude), brandIcons(mono, claude), brandIcons(lively, claude)], [false, false, true]);
check('Lively tints the stock OpenCode glyph too', brandIcons(lively, { agent: true, icon: 'icons/opencode.svg' }), false);
check('shells and other programs stay tinted even in Lively', [brandIcons(lively, shell), brandIcons(lively, undefined)], [false, false]);
check('done is the theme\'s own', [alertColors(harns).done, alertColors(lively).done], [harns.done, lively.done]);

const palettes = Object.entries(OMARCHY_PALETTES);
/** The themes for which `wrong` holds, given the palette as Herdr has it and as harns follows it. */
const themesWhere = wrong => palettes.filter(([, p]) => wrong(p, withOmarchyColors(p))).map(([name]) => name);
const meter = t => [100, 30, 5].map(left => remainingColor(t, left));
const asclepius = OMARCHY_PALETTES.asclepius, following = withOmarchyColors(asclepius);
check('Omarchy selected rows use the palette selection tint', following.selected, asclepius.selection);
check('Omarchy quota bars run from its accent to its red', [remainingColor(following, 100), remainingColor(following, 5)],
  [asclepius.accent, asclepius.ansi1]);
check('Omarchy status colors use its accent and ANSI colors, green only for done', [following.working, following.done, following.blocked],
  [asclepius.accent, asclepius.ansi2, asclepius.ansi1]);
check('Omarchy charts use its colors instead of the harness brands', [seriesColor(following, '#ffffff', 0), seriesColor(following, '#ffffff', 1)],
  [asclepius.accent, asclepius.ansi6]);
check('no Omarchy meter, chart or logo borrows the palette\'s green', themesWhere((p, t) => {
  const own = [p.accent, p.ansi3, p.ansi4, p.ansi5, p.ansi6, p.background, p.foreground].includes(p.ansi2);
  const used = [...meter(t), ...t.omarchyColors.range, ...t.omarchyColors.series, ...backdropAccents(t), ...(themeMarks(t).logoColors ? [] : logoEnds(t))];
  return !own && used.includes(p.ansi2);
}), []);
check('every Omarchy theme tells healthy, warning and critical apart, on its background too', themesWhere((p, t) => {
  const { healthy, warn, crit } = alertColors(t);
  return [[healthy, warn], [warn, crit], [healthy, crit], ...[healthy, warn, crit].map(c => [c, p.background])].some(([a, b]) => difference(a, b) < 0.07);
}), []);
check('a healthy Omarchy meter is the accent, except where the accent is the palette\'s red',
  themesWhere((p, t) => alertColors(t).healthy !== p.accent), ['hello-kitty', 'hollowfall', 'last-horizon']);
check('a critical Omarchy meter is the red, except where the palette has no red',
  themesWhere((p, t) => alertColors(t).crit !== p.ansi1), ['hackerman', 'lumon', 'miasma', 'solitude', 'vantablack', 'white']);
check('each harness keeps a place in an Omarchy chart, the colors that tell apart first', [OMARCHY_PALETTES.nord, OMARCHY_PALETTES['matte-black']].map(p =>
  withOmarchyColors(p).omarchyColors.series), [
  ['#81a1c1', '#88c0d0', '#b48ead', '#ebcb8b', '#bf616a', '#d8dee9', '#81a1c1'],
  ['#e68e0d', '#bebebe', '#d35f5f', '#b91c1c', '#e68e0d', '#d35f5f', '#bebebe'],
]);
check('needing you is the alarm color in every Omarchy theme', themesWhere((_, t) => t.blocked !== alertColors(t).crit), []);
check('a calm reading is the healthy color when following Omarchy, else the accent',
  [calmColor(withOmarchyColors(OMARCHY_PALETTES.hollowfall)), calmColor(lively), calmColor(mono)],
  [OMARCHY_PALETTES.hollowfall.foreground, lively.accent, mono.accent]);
check('the Omarchy logo is its accent over the same accent, sunk', logoEnds(following), ['#675b40', asclepius.accent]);
check('Hollowfall keeps the pair its logo was given', logoEnds(OMARCHY_PALETTES.hollowfall), ['#ed2928', '#2b785f']);
check('a theme is known however its colours are written', themeMarks({ ...OMARCHY_PALETTES.hollowfall, accent: '#ED2928' }).id, 'hollowfall');
check('the logo has the panels it is drawn from', [0, 1, 2, 3, 4].flatMap(i => ['panel', 'blend'].map(kind => `${kind}-${i}.svg`)).filter(file =>
  !existsSync(new URL(`../layouts/harns/mods/harns-chrome/logo/${file}`, import.meta.url))), []);
check('the palettes harns knows are told apart, the rest are its own', ['hollowfall', 'harns-monochrome', 'nord'].map(name =>
  [themeMarks(OMARCHY_PALETTES[name])].map(m => [m.id, m.logo ?? null])[0]), [['hollowfall', null], ['harns-monochrome', 'orb'], ['harns', null]]);
const shipped = readdirSync(new URL('../layouts/harns/mods/harns-chrome/theme-art/', import.meta.url));
check('the art harns ships is named for a kind and a theme it knows', shipped.filter(name =>
  !/^(agent|sub)-[a-z-]+\.svg$|^(logo|home)-[a-z-]+?(\.still)?\.webp$/.test(name) || !THEME_MARKS.some(m => name.replace(/^[a-z]+-|(\.still)?\.\w+$/g, '') === m.id)), []);
check('Omarchy tints agent marks instead of showing their brand colors', brandIcons(following, { agent: true, icon: 'icons/claude.svg' }), false);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
