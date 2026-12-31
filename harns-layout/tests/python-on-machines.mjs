import { readFileSync, readdirSync } from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { batchProgram, compressProgram, compressedReader, readerArgs } from '../../core/model/chat/session.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const source = readFileSync(new URL('../src/shared/python.js', import.meta.url), 'utf8');
let loads = 0;

/** python.js on a desktop whose app lives in `home`, its exec answered by `answer(cmd, args, opts)`; what it ran is kept in `ran`. */
async function desktop(home, answer) {
  const id = `herdr${++loads}`, ran = [];
  globalThis[id] = { appHome: () => home, exec: async (cmd, args, opts) => { ran.push(cmd); return answer(cmd, args, opts); } };
  const code = source.replace(/import \{ appHome, exec \} from "herdr";/, `const { appHome, exec } = globalThis.${id};`);
  return { ran, ...(await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) };
}

const ok = stdout => ({ code: 0, stdout, stderr: '' });
const WINDOWS = 'C:\\Users\\a\\.config\\herdr-app', LINUX = '/home/a/.config/herdr-app';
const linuxMachine = cmd => cmd === 'uname' ? ok('Linux\n') : cmd === 'python3' ? ok('ran') : Promise.reject(new Error('program not found'));
const windowsMachine = cmd => cmd === 'cmd.exe' ? ok('Microsoft Windows [Version 10.0]') : cmd === 'python' ? ok('ran') : Promise.reject(new Error('program not found'));

for (const [name, home] of [['Windows', WINDOWS], ['Linux', LINUX]]) {
  let d = await desktop(home, linuxMachine);
  check(`${name} desktop, Linux machine: python3`, [(await d.python(['-V'], { on: 'm' })).stdout, d.ran.at(-1)], ['ran', 'python3']);
  d = await desktop(home, windowsMachine);
  check(`${name} desktop, Windows machine: py, then python3, then python`, [(await d.python(['-V'], { on: 'm' })).stdout, d.ran], ['ran', ['uname', 'cmd.exe', 'py', 'python3', 'python']]);
  await d.python(['-V'], { on: 'm' });
  check(`${name} desktop: a machine's system is asked once`, d.ran.filter(c => c === 'uname').length, 1);
}
let d = await desktop(LINUX, linuxMachine);
check('Linux desktop, here: python3, nothing asked', [(await d.python(['-V'])).stdout, d.ran], ['ran', ['python3']]);
d = await desktop(LINUX, cmd => cmd === 'uname' ? ok('MINGW64_NT-10.0-26300') : windowsMachine(cmd));
check("a Windows machine with Git's uname is Windows", await d.runsWindows('m'), true);
d = await desktop(LINUX, () => Promise.reject(new Error('cannot reach m')));
await d.runsWindows('m');
check("a machine that can't say is asked again", [await d.runsWindows('m'), d.ran.filter(c => c === 'uname').length], [false, 2]);
d = await desktop(LINUX, cmd => ['py', 'python3', 'python'].includes(cmd) ? Promise.reject(new Error('timed out')) : windowsMachine(cmd));
check("a timeout isn't taken for a missing Python", await d.python([], { on: 'm' }).catch(e => e.message), 'timed out');

const readers = fileURLToPath(new URL('../../core/readers', import.meta.url)).replaceAll('\\', '/');
const program = compressProgram(Buffer.from(readers).toString('base64'));
const run = [['python3'], ['py', '-3'], ['python']].map(([c, ...pre]) => spawnSync(c, [...pre, '-c', program])).find(r => r.status === 0 && r.stdout.length);
const batch = batchProgram(compressedReader(run.stdout.toString().trim())).length;
const t = { harness: { reader: 'claude-code' }, label: 'Claude Code', pid: 1234567, created: 1796578612946, cwd: '/srv/work/' + 'x'.repeat(80), remote: true };
const id = 'a9ab6e35-79db-473f-bfff-350fa738b87e';
const longest = Buffer.from(JSON.stringify([readerArgs(t, { offset: 182875779, path: `/home/a/.claude/projects/${'x'.repeat(100)}/${id}.jsonl`, hint: '1234567', peers: 40, leaf: Array(50).fill(`${id}.v`).join(',') })])).toString('base64').length;
check(`the compressed reader (${batch}) leaves Windows' command line room for a session's longest arguments (${longest})`, readdirSync(readers).length > 0 && batch + longest < 32000, true);

process.exit(failed ? 1 : 0);
