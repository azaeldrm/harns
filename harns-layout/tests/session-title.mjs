import { nameOfSession, nameOfSub, sessionTitle } from '../layouts/harns/mods/harns-tabs/session-title.js';
import { folderName } from '../layouts/harns/mods/harns-tabs/paths.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const claude = { name: 'Claude Code', key: 'claude', agent: true };
const codex = { name: 'Codex', key: 'codex', agent: true };

check('the conversation from a Claude Code title, its spinner and name taken off',
  sessionTitle({ program: claude, title: '\u2733 Claude Code - fix the login bug', cwd: '/srv/app' }), 'fix the login bug');
check('a title opening with a bracket or quote keeps it, after the spinner',
  ['✳ (Skill) Visual Revamp', '⠂ [WIP] the importer', '"Quoted" plan', '✳ “Smart” quotes'].map(title => sessionTitle({ program: claude, title, cwd: '/srv/app' })).join(' | '),
  '(Skill) Visual Revamp | [WIP] the importer | "Quoted" plan | “Smart” quotes');
check('a title that is only the agent name says nothing', sessionTitle({ program: claude, title: 'Claude Code', cwd: '/srv/app' }), '');
check('a path says nothing', sessionTitle({ program: claude, title: '~/code/app', cwd: '/srv/app' }), '');
check('a prompt says nothing', sessionTitle({ program: claude, title: 'azael@homelab: ~', cwd: '/srv/app' }), '');
check('the folder after the conversation is taken off', sessionTitle({ program: claude, title: 'review the PR - app', cwd: '/srv/app' }), 'review the PR');
check('the part after the bar in a Codex title is taken off', sessionTitle({ program: codex, title: 'plan the release | gpt', cwd: '/srv/app' }), 'plan the release');
const agy = { name: 'Antigravity', key: 'antigravity', agent: true };
const oc = { name: 'OpenCode', key: 'opencode', agent: true };
const pi = { name: 'Pi', key: 'pi', agent: true };
const hermes = { name: 'Hermes', key: 'hermes', agent: true };
check('Antigravity CLI prefix with middle dot is taken off',
  sessionTitle({ program: agy, title: 'Antigravity CLI · Fix the sidebar', cwd: '/srv/harns' }), 'Fix the sidebar');
check('Antigravity CLI prefix with plain dot or bullet is taken off',
  ['Antigravity CLI . Fix the sidebar', 'Antigravity CLI • Fix the sidebar'].map(title => sessionTitle({ program: agy, title, cwd: '/srv/harns' })).join(' | '),
  'Fix the sidebar | Fix the sidebar');
check('Antigravity CLI alone or with only the folder says nothing',
  ['Antigravity CLI', 'Antigravity CLI · harns', 'agy · harns'].map(title => sessionTitle({ program: agy, title, cwd: '/srv/harns' })).join('|'),
  '||');
check('OpenCode OC | prefix and CLI prefix are taken off; bare OC says nothing',
  [sessionTitle({ program: oc, title: 'OC | Fix the login', cwd: '/srv/app' }),
   sessionTitle({ program: oc, title: 'OpenCode CLI · Fix the login', cwd: '/srv/app' }),
   sessionTitle({ program: oc, title: 'OC', cwd: '/srv/app' })].join('|'),
  'Fix the login|Fix the login|');
check('every harness strips its "<name> CLI" prefix and bare self-names',
  [sessionTitle({ program: claude, title: 'Claude CLI · refactor auth', cwd: '/srv/app' }),
   sessionTitle({ program: codex, title: 'Codex CLI · ship release', cwd: '/srv/app' }),
   sessionTitle({ program: pi, title: 'π · check logs', cwd: '/srv/app' }),
   sessionTitle({ program: pi, title: 'Pi CLI · check logs', cwd: '/srv/app' }),
   sessionTitle({ program: hermes, title: 'Hermes CLI · run audit', cwd: '/srv/app' }),
   sessionTitle({ program: hermes, title: 'Hermes Agent · run audit', cwd: '/srv/app' }),
   sessionTitle({ program: hermes, title: 'Hermes Agent', cwd: '/srv/app' })].join('|'),
  'refactor auth|ship release|check logs|check logs|run audit|run audit|');
check('hc\'s program keys find their harness: claude for Claude Code, agy for Antigravity',
  [sessionTitle({ program: { name: 'claude', key: 'claude' }, title: 'Claude Code · refactor auth', cwd: '/srv/app' }),
   sessionTitle({ program: { name: 'agy', key: 'agy' }, title: 'Antigravity CLI · Fix the sidebar', cwd: '/srv/app' }),
   sessionTitle({ app: 'antigravity', title: 'AGY | Fix the sidebar', cwd: '/srv/app' })].join('|'),
  'refactor auth|Fix the sidebar|Fix the sidebar');
check('Codex by its app alone: name, then the part after the last bar, taken off',
  sessionTitle({ app: 'codex', title: 'Codex · plan the release | gpt | x', cwd: '/srv/app' }), 'plan the release | gpt');
check('the bar is only cut from Codex: another harness keeps it',
  sessionTitle({ program: claude, title: 'plan A | plan B', cwd: '/srv/app' }), 'plan A | plan B');
check('a folder after the bar goes for any harness',
  sessionTitle({ program: oc, title: 'OC | Fix the login | app', cwd: '/srv/app' }), 'Fix the login');
check("a silent terminal takes the title its harness keeps", nameOfSession({ program: agy, title: '' }, { logged: 'Tab Extreme Linux Plan', name: 'tbx-root' }), 'Tab Extreme Linux Plan');
check("a terminal titled only with its CLI name falls back to the harness's title",
  nameOfSession({ program: agy, title: 'Antigravity CLI · harns', cwd: '/srv/harns' }, { logged: 'Tab Extreme Linux Plan', name: 'tbx-root' }),
  'Tab Extreme Linux Plan');
check("without one, its terminal's name", nameOfSession({ program: agy, title: 'Antigravity' }, { logged: '', name: 'tbx-root' }), 'tbx-root');
check('what the terminal title says comes first', nameOfSession({ program: claude, title: 'fix the login' }, { logged: 'x', name: 'y' }), 'fix the login');
check('nothing said anywhere', nameOfSession({ program: agy, title: '' }), '');
check('a sub-agent: its terminal title first', nameOfSub({ program: claude, title: 'fix the login' }, { logged: 'x', name: 'q4-build' }), 'fix the login');
check("a silent sub-agent: the name it was started with, before the harness's title", nameOfSub({ program: agy, title: '' }, { logged: 'Plan', name: 'maya-q4' }), 'maya-q4');
check("a silent, unnamed sub-agent: the harness's title", nameOfSub({ program: agy, title: '' }, { logged: 'Plan', name: '' }), 'Plan');
check('no pane, no title', sessionTitle(undefined), '');
check('a Windows folder name', folderName('C:\\Users\\Azael\\harns\\'), 'harns');
check('a Unix folder name', folderName('/srv/code/murmur'), 'murmur');

if (failed) { console.log(`${failed} failed`); process.exit(1); }

check("text after a stripped prefix keeps its leading marks", sessionTitle({ title: "Claude Code - #42 fix login", program: { name: "Claude Code", key: "claude" }, app: "claude-code" }), "#42 fix login");
check("a slash command after a stripped prefix still says nothing", sessionTitle({ title: "Claude Code - /compact", program: { name: "Claude Code", key: "claude" }, app: "claude-code" }), "");
