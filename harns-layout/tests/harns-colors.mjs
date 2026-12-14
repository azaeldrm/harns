import { applyColorTheme, colorChoice, themeToApply } from '../layouts/harns/mods/harns-chrome/harns-colors.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

check('Monochrome until a choice is made', colorChoice(undefined), 'mono');
check('until then, Omarchy where it is available', [colorChoice(undefined, true), themeToApply(undefined, 'harness', true)].join(), 'omarchy,omarchy');
check('a choice made is kept where Omarchy is available', [colorChoice('mono', true), themeToApply('mono', 'harness', true)].join(), 'mono,');
check('an unknown choice is Monochrome', colorChoice('purple'), 'mono');
check('harns colours over the monochrome theme: switch', themeToApply('harns', 'harness'), 'harness-color');
check('Monochrome over the colour theme: switch back', themeToApply('mono', 'harness-color'), 'harness');
check('already wearing the choice: nothing', themeToApply('harns', 'harness-color'), null);
check('a theme from herdr\'s menu is left alone', themeToApply('harns', 'graphite'), null);
check('a light and dark pair is left alone', themeToApply('harns', { light: 'paper', dark: 'harness' }), null);
check('Omarchy is a saved choice', colorChoice('omarchy'), 'omarchy');
check('Omarchy is restored when available', themeToApply('omarchy', 'harness', true), 'omarchy');
check('Omarchy is not restored without its palette', themeToApply('omarchy', 'harness'), null);
check('Omarchy picked in Herdr is left alone', themeToApply('mono', 'omarchy', true), null);

const command = (name, args) => `${name} ${JSON.stringify(args)}`;
let applied;
const run = (...args) => { applied = command(...args); };
applyColorTheme(run, { id: 'root', theme: 'harness' }, 'omarchy');
check('Omarchy sets the layout theme for both appearances', applied,
  command('layout.set', { layout: { id: 'root', theme: 'omarchy' } }));
applyColorTheme(run, { id: 'root', theme: 'omarchy' }, 'harness-lively');
check('Leaving Omarchy removes its layout theme', applied,
  command('layout.set', { layout: { id: 'root', theme: 'harness-lively' } }));
applyColorTheme(run, { id: 'root', theme: 'harness' }, 'harness-lively');
check('Switching between bundled themes uses the picker', applied, command('app.theme', { name: 'harness-lively' }));

if (failed) { console.log(`${failed} failed`); process.exit(1); }
