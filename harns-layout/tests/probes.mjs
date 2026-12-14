import { linuxProbe, macosProbe, pythonAccountProbe, windowsProbe, windowsAccountProbe } from '../layouts/harns/mods/harns-status/probes.js';
import { fromProbe } from '../layouts/harns/mods/harns-status/usage.js';
import { execFileSync, spawnSync } from 'child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`); if (!ok) failed++; };
const windows = process.platform === 'win32';

const bin = mkdtempSync(join(tmpdir(), 'harness-codex-'));
writeFileSync(join(bin, 'codex.mjs'), `
import { createInterface } from 'readline';
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.method === 'initialize') console.log(JSON.stringify({ id: m.id, result: {} }));
  else if (m.method === 'account/rateLimits/read') {
    console.log(JSON.stringify({ method: 'some/notification', params: {} }));
    console.log(JSON.stringify({ id: m.id, result: { rateLimits: {
      primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: 100 },
      secondary: { usedPercent: 3, windowDurationMins: 10080, resetsAt: 900 } } } }));
  }
}
`);
if (windows) writeFileSync(join(bin, 'codex.cmd'), `@"${process.execPath}" "%~dp0codex.mjs" %*\r\n`);
else {
  writeFileSync(join(bin, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/codex.mjs" "$@"\n`);
  chmodSync(join(bin, 'codex'), 0o755);
}
writeFileSync(join(bin, 'agy.mjs'), `
import { existsSync, readFileSync } from 'fs';
const said = new URL('./agy.json', import.meta.url);
if (process.argv.slice(2).join(' ') !== 'usage --json') process.exit(2);
if (!existsSync(said)) { console.error('Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.'); process.exit(1); }
console.log(readFileSync(said, 'utf8'));
`);
if (windows) writeFileSync(join(bin, 'agy.cmd'), `@"${process.execPath}" "%~dp0agy.mjs" %*\r\n`);
else {
  writeFileSync(join(bin, 'agy'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/agy.mjs" "$@"\n`);
  chmodSync(join(bin, 'agy'), 0o755);
}
const home = mkdtempSync(join(tmpdir(), 'harness-probe-'));

/**
 * What the probe `script` prints, with the stand-in codex and agy first on the PATH (`standIns`) or not. `system` false
 * leaves the system's own folders out too, as a real codex or agy may be installed there.
 */
let run;
if (windows) {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const system = [`${root}\\System32`, root, `${root}\\System32\\WindowsPowerShell\\v1.0`];
  run = (script, standIns) => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { SystemRoot: root, USERPROFILE: home, PATHEXT: '.COM;.EXE;.BAT;.CMD', PATH: [standIns ? bin : null, ...system].filter(Boolean).join(';') },
    stdio: ['ignore', 'pipe', 'ignore'] }).toString());
} else {
  const python = [['python3'], ['python'], ['py', '-3']].find(([exe, ...args]) =>
    spawnSync(exe, [...args, '-c', 'import sys; sys.exit(sys.version_info[0] != 3)']).status === 0);
  if (!python) { console.log('FAIL Python 3 is needed for these probes (python3, python or py -3)'); process.exit(1); }
  const [exe, ...args] = python;
  const program = spawnSync(exe, [...args, '-c', 'import sys; print(sys.executable)']).stdout.toString().trim();
  run = (script, standIns, system = true) => JSON.parse(execFileSync(program, ['-c', script], {
    env: { HOME: home, PATH: [standIns && bin, system && '/usr/bin', system && '/bin'].filter(Boolean).join(':') || home, SHELL: '/bin/false' } }).toString());
}
const accountProbe = windows ? windowsAccountProbe : pythonAccountProbe;

const out = run(accountProbe(['Claude', 'Codex']), true);
check('Codex: the account limits app-server reports, by window length',
  JSON.stringify(out.Codex) === JSON.stringify({ fiveHour: { used: 10, resetsAt: 100 }, sevenDay: { used: 3, resetsAt: 900 } }), JSON.stringify(out.Codex));
check('Claude with no login here: signed out, and no request made', out.Claude?.error === 'Signed out', JSON.stringify(out.Claude));

const none = run(accountProbe(['Codex']), false, false);
check('no codex anywhere: not installed', JSON.stringify(none) === JSON.stringify({ Codex: { error: 'Not installed' } }), JSON.stringify(none));
const one = run(accountProbe(['Codex']), true);
check('only the services asked for', Object.keys(one).join() === 'Codex', JSON.stringify(one));

const agy = withIt => run(accountProbe(['Antigravity']), withIt, withIt).Antigravity;
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
same('no agy anywhere: not installed', agy(false), { error: 'Not installed' });
same('agy signed out: says so', agy(true), { error: 'Signed out' });
const bucket = (id, window, left, at) => ({ id, window, ...(left == null ? {} : { remaining_fraction: left }), reset_time: at });
const groups = [{ name: 'Claude and GPT models', buckets: [bucket('3p-weekly', 'weekly', 1, '2026-12-13T22:15:20Z'), bucket('3p-5h', '5h', 0.995, '2026-12-07T03:15:20Z')] },
  { name: 'Gemini Models', buckets: [bucket('gemini-weekly', 'weekly', 0.91, '2026-12-13T22:15:02Z'), bucket('gemini-5h', '5h', 0.67, '2026-12-07T03:15:02Z')] }];
const says = list => writeFileSync(join(bin, 'agy.json'), JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: list } } }));
says(groups);
const read = fromProbe(agy(true)), used = w => [w.used, w.resetsAt];
same("Antigravity: its Gemini limits as used, by window, whatever their order", [used(read.fiveHour), used(read.sevenDay)], [[33, 1796613302], [9, 1797200102]]);
same('and its limits for other models, named', read.also.map(g => [g.name, used(g.fiveHour), used(g.sevenDay)]), [['Claude and GPT models', [0.5, 1796613320], [0, 1797200120]]]);
says([{ name: 'Gemini Models', buckets: [bucket('gemini-5h', '5h', null, '2026-12-07T03:15:02Z')] }]);
same('a limit with nothing left to report is used up', fromProbe(agy(true)), { fiveHour: { used: 100, resetsAt: 1796613302 }, sevenDay: null });
writeFileSync(join(bin, 'agy.json'), 'not json');
same('an answer of another shape is no answer', agy(true), { error: 'No answer' });
same('all three together', Object.keys(run(accountProbe(['Claude', 'Codex', 'Antigravity']), true)).sort(), ['Antigravity', 'Claude', 'Codex']);

const stats = run(windows ? windowsProbe([]) : process.platform === 'darwin' ? macosProbe([]) : linuxProbe([]), false);
check('the stats probe reads stats only', typeof stats.memory === 'number' && !('usage' in stats), JSON.stringify(stats).slice(0, 120));
process.exit(failed ? 1 : 0);
