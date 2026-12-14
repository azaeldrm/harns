import { family, stepIn, parentIn, readable } from '../layouts/harns/mods/machine-sidebar/sub-agents.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const agent = (address, parent = null, more = {}) => ({ address, parent, state: 'live', report: { app: 'claude-code' }, ...more });
const all = [
  agent('m/t1'), agent('m/t2', 'm/t1'), agent('m/t3', 'm/t1', { report: { app: 'codex' } }), agent('m/t4', 'm/t2'),
  agent('m/t5', 'm/t1', { report: null, program: { key: 'bash' } }), agent('m/t6', 'm/t5'),
  agent('m/t7', 'm/t1', { state: 'finished' }), agent('m/t8', 'm/t1'), agent('m/t9'),
];
const listed = new Set(['m/t1', 'm/t8', 'm/t9']);
const members = family(all, 'm/t1', listed);

check('an agent, then its sub-agents as the sidebar nests them, less shells, finished ones and those with a pane', members, ['m/t1', 'm/t2', 'm/t4', 'm/t3', 'm/t6']);
check('down goes to the first sub-agent, and past the last back to the agent', [stepIn(members, 'm/t1', 1), stepIn(members, 'm/t6', 1)], ['m/t2', 'm/t1']);
check('up goes the other way round', [stepIn(members, 'm/t1', -1), stepIn(members, 'm/t2', -1)], ['m/t6', 'm/t1']);
check('one shown that is gone counts as the agent', stepIn(members, 'm/t7', 1), 'm/t2');
check('a nested sub-agent shows in the pane of the closest agent that has one', [parentIn(all, 'm/t4', listed), parentIn(all, 'm/t6', listed)], ['m/t1', 'm/t1']);
check('one with no such agent has nowhere to show', [parentIn(all, 'm/t1', listed), parentIn([agent('a', 'b'), agent('b', 'a')], 'a', listed)], [null, null]);
check('the chat reads agents, not shells', [readable(all[1]), readable(all[4]), readable({ program: { key: 'pi' } })], [true, false, true]);

process.exit(failed ? 1 : 0);
