import { attentionAgents, keepsFold } from '../layouts/harns/mods/machine-sidebar/attention.js';
import { FOLDED_AGENTS, showFoldedAgents } from '../layouts/harns/mods/machine-sidebar/folded-agents.js';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const agent = (address, status) => ({ address, status });
const list = [
  agent('m/t1', 'blocked'), agent('m/t2', 'working'), agent('m/t3', 'done'),
  agent('m/t4', 'idle'), agent('m/t5', 'blocked'),
];

check('a folded machine shows only blocked and unseen done agents, in order',
  attentionAgents(list).map(a => a.address), ['m/t1', 'm/t3', 'm/t5']);
check('checking a done agent or answering a blocked one takes it out of the folded list',
  attentionAgents([agent('m/t3', 'idle'), agent('m/t1', 'working'), agent('m/t5', 'done')]).map(a => a.address), ['m/t5']);
check('nothing to attend to shows nothing', attentionAgents([agent('m/t2', 'working'), agent('m/t4', 'idle')]), []);
check('folded attention is on unless the sidebar setting turns it off',
  [showFoldedAgents(undefined), showFoldedAgents(null), showFoldedAgents(true), showFoldedAgents(false), FOLDED_AGENTS],
  [true, true, true, false, 'harness.folded-agents']);
check('selecting a visible attention agent keeps its machine folded, but a sub-agent or hidden agent unfolds it',
  [keepsFold(list, 'm/t1'), keepsFold(list, 'm/t3'), keepsFold(list, 'm/t2'), keepsFold(list, 'm/t1', true), keepsFold(list, 'm/t1', false, false)],
  [true, true, false, false, false]);

process.exit(failed ? 1 : 0);
