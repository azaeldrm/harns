import { agentCounts, machineRows, modelKey, modelMix, modelName, partHeights, spanDays, parseContainers, partForms, readContainers, resetIn, todayStats, weekByHarness } from '../layouts/harns/mods/harns-stats/stats.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`); if (!ok) failed++; };

const now = new Date(2026, 11, 9, 15, 0).getTime();
const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate() - n); return d.getTime(); };
const slot = ms => String(Math.floor(ms / 900000) * 900);
const hours = {
  pc: { claude: { [slot(now)]: [100, 0], [slot(daysAgo(1))]: [700, 0], [slot(daysAgo(9))]: [5000, 0] }, pi: { [slot(daysAgo(3))]: [70, 0] } },
  server: { codex: { [slot(now)]: [20, 0], [slot(daysAgo(6))]: [10, 0] } },
};

const t = todayStats(hours, now);
check('today counts every machine and harness so far', t.today === 120, JSON.stringify(t));
check('the average is of the 14 days the columns show, today included', t.average === (120 + 700 + 70 + 10 + 5000) / 14, JSON.stringify(t));
check('a shorter span averages only its days', todayStats(hours, now, 2).average === (120 + 700) / 2);
check('nothing read: zero today and on average', JSON.stringify(todayStats(null, now)) === '{"today":0,"average":0}');

const week = weekByHarness(hours, now);
check('the week by harness, busiest first, only the last seven days', JSON.stringify(week.map(h => [h.id, h.fresh])) === '[["claude",800],["pi",70],["codex",30]]', JSON.stringify(week.map(h => [h.id, h.fresh])));
check('each keeps its name, colour and place in the list', week[0].name === 'Claude Code' && week[0].color && week[0].index === 0 && week[1].index === 3);

check('working and waiting agents are counted', JSON.stringify(agentCounts([{ status: 'working' }, { status: 'blocked' }, { status: 'working' }, { status: 'idle' }])) === '{"working":2,"blocked":1}');
check('no agents: none of either', JSON.stringify(agentCounts(undefined)) === '{"working":0,"blocked":0}');
const subs = [{ address: 'pc/1', status: 'idle' }, { address: 'pc/2', status: 'working' }, { address: 'pc/3', status: 'working' }, { address: 'pc/4', status: 'error' }, { address: 'pc/5' }];
check('sub-agents count from their terminals, each address once, an agent state from agents first, errors as waiting',
  JSON.stringify(agentCounts([{ address: 'pc/1', status: 'working' }, { address: 'pc/9', status: 'blocked' }], subs)) === '{"working":3,"blocked":2}',
  JSON.stringify(agentCounts([{ address: 'pc/1', status: 'working' }, { address: 'pc/9', status: 'blocked' }], subs)));

const machinesList = [{ name: null, layout: 'ready' }, { name: 'homelab-compute', layout: 'ready' }, { name: 'homelab-media', layout: 'connecting' }];
const stat = { '@local': { cpu: 30, memory: 55, gpu: [], at: 1000 }, 'homelab-compute': { cpu: 80, memory: 40, gpu: ['RTX 3090|12|1|24'], at: 1000 } };
const rows = machineRows(machinesList, [{ address: 't1', status: 'working' }, { address: 'homelab-compute/t4', status: 'blocked' }],
  [{ address: 'homelab-compute/t4', status: 'idle' }, { address: 'homelab-compute/t5', status: 'working' }, { address: 'homelab-compute/t6' }, { address: 'homelab-compute/t7', status: 'error' }], stat, 5000);
check('a row per machine in order, this computer as @local', JSON.stringify(rows.map(r => [r.key, r.online])) === '[["@local",true],["homelab-compute",true],["homelab-media",false]]', JSON.stringify(rows.map(r => [r.key, r.online])));
check('agents count on the machine their address names, local ones on this computer', JSON.stringify(rows.map(r => [r.agents, r.working, r.blocked])) === '[[1,1,0],[3,1,2],[0,0,0]]', JSON.stringify(rows.map(r => [r.agents, r.working, r.blocked])));
check('a current sample gives its cpu, memory and gpu lines', rows[1].cpu === 80 && rows[1].memory === 40 && rows[1].gpu.length === 1);
check('a machine without a sample reads unknown', rows[2].cpu === null && rows[2].memory === null && rows[2].gpu.length === 0);
check('a sample older than 15 s reads unknown', machineRows(machinesList, [], [], stat, 20000)[0].cpu === null);
const parts = [{ id: 'today', regular: 200, compact: 150 }, { id: 'limits', regular: 180, compact: 110 }];
check('every part regular when its equal share holds it', JSON.stringify(partForms(parts, 420)) === '{"today":"regular","limits":"regular"}');
check('a part whose share is too small for its regular form goes compact', JSON.stringify(partForms(parts, 380)) === '{"today":"compact","limits":"regular"}', JSON.stringify(partForms(parts, 380)));
check('a part alone takes the whole height', partForms([parts[0]], 210).today === 'regular');
check('before the height is known, all compact', JSON.stringify(partForms(parts, 0)) === '{"today":"compact","limits":"compact"}');
const ps = [
  JSON.stringify({ Names: 'jellyfin', Image: 'jellyfin/jellyfin:latest', Status: 'Up 3 hours (healthy)' }),
  JSON.stringify({ Names: 'sonarr', Image: 'linuxserver/sonarr', Status: 'Up 2 days (unhealthy)' }),
  JSON.stringify({ Names: 'caddy', Image: 'caddy:2', Status: 'Up 5 minutes' }),
  'WARNING: not json', JSON.stringify({ Image: 'no-name' }),
].join(String.fromCharCode(10));
const parsed = parseContainers(ps);
check('docker ps lines become containers, others skipped', JSON.stringify(parsed.map(c => [c.name, c.up, c.health])) === '[["jellyfin","Up 3 hours","healthy"],["sonarr","Up 2 days","unhealthy"],["caddy","Up 5 minutes",null]]', JSON.stringify(parsed));
check('a container keeps its image', parsed[0].image === 'jellyfin/jellyfin:latest');
const execWith = r => async () => r;
check('a machine that answers gives its containers', (await readContainers(execWith({ code: 0, stdout: ps }), 'box')).list.length === 3);
check('no docker reads as missing', (await readContainers(async () => { throw new Error('spawn docker ENOENT: not found'); }, null)).missing === true);
check('a daemon that is down reads as an error in its own words',
  (await readContainers(execWith({ code: 1, stderr: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?' }), 'box')).error.startsWith('Cannot connect'));
check('model ids lose their provider, claude- prefix, date and effort', JSON.stringify(['anthropic/claude-opus-5-5-20261101', 'gemini-4-neon-xhigh', 'gemini-4-neon-high', 'deepseek-v4.1-flash', '<synthetic>'].map(modelKey)) === '["opus-5-5","gemini-4-neon","gemini-4-neon","deepseek-v4.1-flash",null]');
check('quantizations, builds and context lengths fold into their model', JSON.stringify(['glm-4.7-flash:q4_K_M', 'glm-4.7-flash:q8_0', 'qwen3.8-flash-next-unsloth-ud-iq4_xs', 'qwen3.8-27b-ud-q6-xl', 'qwen3.5:35b-a3b-256k', 'gpt-5.6-terra'].map(modelKey)) === '["glm-4.7-flash","glm-4.7-flash","qwen3.8-flash-next","qwen3.8-27b","qwen3.5-35b-a3b","gpt-5.6-terra"]', JSON.stringify(['glm-4.7-flash:q4_K_M', 'glm-4.7-flash:q8_0', 'qwen3.8-flash-next-unsloth-ud-iq4_xs', 'qwen3.8-27b-ud-q6-xl', 'qwen3.5:35b-a3b-256k', 'gpt-5.6-terra'].map(modelKey)));
check('sizes read in capitals', JSON.stringify(['qwen3.8-27b', 'glm-4.7-flash', 'qwen3.5-35b-a3b'].map(modelName)) === '["Qwen3.8 27B","GLM 4.7 Flash","Qwen3.5 35B A3B"]', JSON.stringify(['qwen3.8-27b', 'glm-4.7-flash', 'qwen3.5-35b-a3b'].map(modelName)));
check('spans count their days, the year from 1 January', spanDays('14', now) === 14 && spanDays('30', now) === 30 && spanDays('year', new Date(2026, 0, 1, 9).getTime()) === 1 && spanDays('year', new Date(2026, 1, 1, 9).getTime()) === 32);
check('model names read as people write them', JSON.stringify(['opus-5-5', 'gpt-6.1-sol', 'gemini-4-neon', 'deepseek-v4.1-flash', 'Maya-XS'.toLowerCase(), '?'].map(modelName)) === '["Opus 5.5","GPT 6.1 Sol","Gemini 4 Neon","DeepSeek V4.1 Flash","Maya XS","Unknown model"]', JSON.stringify(['opus-5-5', 'gpt-6.1-sol', 'gemini-4-neon', 'deepseek-v4.1-flash', 'maya-xs', '?'].map(modelName)));
const mix = modelMix({
  pc: { claude: { [slot(now)]: [100, 0, { 'claude-opus-5-5': 90, '<synthetic>': 0, 'claude-sonnet-5-5': 10 }] }, pi: { [slot(daysAgo(2))]: [40, 0, { 'deepseek-v4.1-flash': 40 }] } },
  server: { hermes: { [slot(now)]: [60, 0, { 'deepseek-v4.1-flash': 60 }] }, antigravity: { [slot(daysAgo(1))]: [30, 0, { 'gemini-4-neon-high': 20, 'gemini-4-neon-xhigh': 10 }] }, claude: { [slot(daysAgo(30))]: [999, 0, { 'claude-opus-5-5': 999 }] } },
}, now);
check('models add up across machines and harnesses, efforts folded, only the shown days, busiest first', JSON.stringify(mix.map(m => [m.name, m.fresh])) === '[["DeepSeek V4.1 Flash",100],["Opus 5.5",90],["Gemini 4 Neon",30],["Sonnet 5.5",10]]', JSON.stringify(mix.map(m => [m.name, m.fresh])));
check('each model has its family', JSON.stringify(mix.map(m => m.family)) === '["deepseek","anthropic","google","anthropic"]');
check('readings from before the per-model split give no models', modelMix({ pc: { claude: { [slot(now)]: [100, 0] } } }, now).length === 0);
const sum = a => a.reduce((n, v) => n + v, 0);
for (const [label, values] of [['14 days', [57, 25, 7, 4, 4, 2]], ['30 days', [69, 16, 5, 3, 3, 4]], ['the year', [24, 11, 11, 10, 10, 34]], ['many tiny parts', [97, 0.5, 0.5, 0.5, 0.5, 1]]]) {
  const parts = partHeights(values, 104, 2, 2);
  check(`column parts fill the column exactly for ${label}`, sum(parts) + 2 * (parts.length - 1) === 104 && parts.every(h => h >= 2), JSON.stringify(parts));
}
check('column parts follow their shares', JSON.stringify(partHeights([3, 1], 42, 2, 2)) === '[30,10]', JSON.stringify(partHeights([3, 1], 42, 2, 2)));
check('a reset within a day reads in hours and minutes', resetIn(1000 + 4 * 3600 + 48 * 60, 1000) === 'in 4h 48m', resetIn(1000 + 4 * 3600 + 48 * 60, 1000));
check('a reset days away reads in days and hours', resetIn(1000 + 3 * 86400 + 11 * 3600, 1000) === 'in 3d 11h');
check('a past or unknown reset reads as nothing', resetIn(500, 1000) === '' && resetIn(null, 1000) === '');

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll stats tests passed.');
