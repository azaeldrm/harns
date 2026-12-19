/**
 * The stats panel's numbers, from shared `usage.tokens`'s hours (every machine's quarter hours by harness) and herdr's
 * agents: today against the days before, the week by harness, and when a limit resets.
 */
import { HARNESSES, dailyUsage } from './token-usage.js';

/** How many days the stats panel's columns show, and its average covers. */
export const SHOWN_DAYS = 14;

/** Today's fresh tokens so far, and the average of the last `count` days, today's included: the days the columns show. */
export function todayStats(byMachine, now = Date.now(), count = SHOWN_DAYS) {
  return todayOf(dailyUsage(byMachine, now, count));
}

/** Today's fresh tokens and the average over `days` (dailyUsage's, today last), as todayStats gives them. */
export function todayOf(days) {
  return { today: days.at(-1).fresh, average: days.reduce((sum, d) => sum + d.fresh, 0) / days.length };
}

/** Each harness's fresh tokens over the last seven days, today's included, the busiest first; none that spent nothing. */
export function weekByHarness(byMachine, now = Date.now()) {
  return harnessTotals(dailyUsage(byMachine, now, 7));
}

/**
 * Each harness's fresh tokens over `days` (dailyUsage's), the busiest first, none that spent nothing: weekByHarness
 * from the last seven of days already added up.
 */
export function harnessTotals(days) {
  return HARNESSES.map((h, index) => ({ ...h, index, fresh: days.reduce((sum, d) => sum + (d.harnesses[h.id]?.fresh ?? 0), 0) }))
    .filter(h => h.fresh > 0)
    .sort((a, b) => b.fresh - a.fresh);
}

/**
 * How many agents and sub-agents are working and how many wait on the person, each counted once by its address: the
 * state herdr's `agents` gives, else the one its terminal reports (`terminals`, where sub-agents are), an error counted
 * as waiting, as the sidebar shows them.
 */
export function agentCounts(list, terminals = []) {
  const states = new Map((terminals ?? []).filter(k => k?.address && k.status).map(k => [k.address, k.status]));
  (list ?? []).forEach((a, i) => states.set(a?.address ?? `agent-${i}`, a?.status));
  const all = [...states.values()];
  return {
    working: all.filter(s => s === 'working').length,
    blocked: all.filter(s => s === 'blocked' || s === 'error').length,
  };
}

/**
 * When a limit resets, from its `resetsAt` (epoch seconds): "in 4h 48m" within a day, "in 3d 11h" past it, "" when
 * unknown or already past.
 */
export function resetIn(resetsAt, now = Date.now() / 1000) {
  const left = Number(resetsAt) - now;
  if (!Number.isFinite(left) || left <= 0) return '';
  return left >= 86400
    ? `in ${Math.floor(left / 86400)}d ${Math.floor((left % 86400) / 3600)}h`
    : `in ${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m`;
}

/** How long a machine's sample counts as current, after which its bars read as unknown. */
const FRESH_MS = 15000;

/**
 * A row per machine of `list` (herdr's machines; `name` null for this computer), in its order: its key (`@local` for
 * this computer), whether it's connected, how many agents and sub-agents it runs and how many of them work and wait
 * (each address once, as agentCounts takes them, on the machine its address names before a "/"), and its CPU and memory
 * shares and GPU lines from `stats` (shared `machine.stats`) when its sample is newer than FRESH_MS, else null.
 */
export function machineRows(list, agentList, terminalList, stats, now = Date.now()) {
  const states = new Map((terminalList ?? []).filter(k => k?.address && k.status).map(k => [k.address, k.status]));
  (agentList ?? []).forEach(a => { if (a?.address) states.set(a.address, a.status); });
  const machineOf = address => (address.includes('/') ? address.slice(0, address.lastIndexOf('/')) : null);
  return (list ?? []).map(m => {
    const key = m.name ?? '@local';
    const mine = [...states].filter(([address]) => machineOf(address) === (m.name ?? null)).map(([, s]) => s);
    const sample = stats?.[key];
    const fresh = Boolean(sample) && !sample.error && now - sample.at <= FRESH_MS;
    return {
      key, name: m.name ?? null, online: m.layout === 'ready',
      agents: mine.length,
      working: mine.filter(s => s === 'working').length,
      blocked: mine.filter(s => s === 'blocked' || s === 'error').length,
      cpu: fresh && Number.isFinite(sample.cpu) ? sample.cpu : null,
      memory: fresh && Number.isFinite(sample.memory) ? sample.memory : null,
      gpu: fresh ? sample.gpu ?? [] : [],
    };
  });
}

/**
 * Which form each part of the stats panel takes in `height` (design px): every part (`{ id, regular, compact }`, the
 * heights each form needs) gets an equal share, and is "regular" where its share holds its regular form, else
 * "compact". Returns `{ id: form }`.
 */
export function partForms(parts, height) {
  const share = parts.length ? height / parts.length : 0;
  return Object.fromEntries(parts.map(p => [p.id, Number.isFinite(share) && share >= p.regular ? 'regular' : 'compact']));
}

/**
 * The containers `docker ps --format '{{json .}}'` printed (`stdout`), one JSON object a line: each its name, image,
 * how long it's been up ("Up 3 hours", its health left out) and its health ("healthy", "unhealthy", "starting" or
 * null). Lines that aren't such objects are skipped.
 */
export function parseContainers(stdout) {
  return String(stdout ?? '').split('\n').map(line => line.trim()).filter(Boolean).flatMap(line => {
    let c;
    try { c = JSON.parse(line); } catch { return []; }
    if (!c || typeof c !== 'object' || !c.Names) return [];
    const status = String(c.Status ?? '');
    const health = /\((healthy|unhealthy|health: starting)\)/.exec(status)?.[1]?.replace('health: ', '') ?? null;
    return [{ name: String(c.Names), image: String(c.Image ?? ''), up: status.replace(/\s*\([^)]*\)\s*$/, '').trim(), health }];
  });
}

/**
 * The containers running on machine `host` (null for this computer), read with `exec` (herdr's): their list
 * (parseContainers), `{ missing: true }` where the machine has no Docker, or `{ error }` with Docker's own words where it
 * couldn't be read (a daemon that's down, a user outside the docker group).
 */
export async function readContainers(exec, host) {
  const r = await exec('docker', ['ps', '--format', '{{json .}}'], host == null ? { timeout: 15000 } : { on: host, timeout: 15000 }).catch(e => ({ code: 127, stderr: String(e?.message ?? e) }));
  if (r.code === 0) return { list: parseContainers(r.stdout) };
  const said = String(r.stderr ?? '').trim();
  if (r.code === 127 || /not found|not recognized|no such file|cannot find/i.test(said) && !/daemon/i.test(said)) return { missing: true };
  return { error: said.split('\n').at(-1) || 'Docker could not be read' };
}

const EFFORTS = /-(minimal|low|medium|high|xhigh|max)$/;
const BUILDS = /-(unsloth|ud|gguf|awq|gptq|mlx|exl2|i?q\d\w*|fp16|bf16|f16|int[48])(-.*)?$/;
const WORDS = { gpt: 'GPT', deepseek: 'DeepSeek', glm: 'GLM', qwen: 'Qwen', llama: 'Llama', xs: 'XS', xl: 'XL' };

/**
 * A model id as the stats panel groups it: without a provider before a "/", a "claude-" prefix, a date after it, an
 * effort level at its end (`gemini-4-neon-high` and `-xhigh` are one model), a quantization or build (`:q8_0`,
 * `-unsloth-ud-iq4_xs`) or a context length (`-256k`), in lower case. Null for "<synthetic>", Claude Code's own
 * placeholder.
 */
export function modelKey(id) {
  const raw = String(id ?? '?');
  if (raw === '<synthetic>') return null;
  return raw.split('/').pop().toLowerCase().replace(/:/g, '-').replace(/^claude-/, '').replace(/-\d{8}$/, '')
    .replace(BUILDS, '').replace(/-\d+k$/, '').replace(EFFORTS, '') || '?';
}

const KEYS = new Map();

/**
 * modelKey of `id`, remembered: a reading names the same few models in thousands of quarter hours, and working a key
 * out takes several regular expressions. Forgets them all past a thousand names, so it never grows without end.
 */
function knownKey(id) {
  const raw = String(id ?? '?');
  let key = KEYS.get(raw);
  if (key === undefined) {
    if (KEYS.size >= 1000) KEYS.clear();
    key = modelKey(raw);
    KEYS.set(raw, key);
  }
  return key;
}

/**
 * A model's name for people, from its key (modelKey): "Opus 5.5", "GPT 6.1 Sol", "Gemini 4 Neon", "DeepSeek V4.1 Flash";
 * "Unknown model" where the harness didn't say. Numbers that follow each other join with a dot.
 */
export function modelName(key) {
  if (!key || key === '?') return 'Unknown model';
  const parts = key.split('-').filter(Boolean);
  const out = [];
  for (const part of parts) {
    if (/^\d+$/.test(part) && /^\d+(\.\d+)?$/.test(out.at(-1) ?? '')) { out[out.length - 1] += `.${part}`; continue; }
    out.push(part);
  }
  return out.map(w => WORDS[w] ?? (/^(v\d|a?\d+(\.\d+)?b$)/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

/** Which family colours a model: the maker its key names, else "other". */
export function modelFamily(key) {
  if (/^(opus|sonnet|haiku)/.test(key)) return 'anthropic';
  if (/^(gpt|o\d|codex)/.test(key)) return 'openai';
  if (/^gemini/.test(key)) return 'google';
  if (/^deepseek/.test(key)) return 'deepseek';
  return 'other';
}

/** The spans the Models part can cover, in the order its button steps through them. */
export const MODEL_SPANS = ['14', '30', 'year'];

/** How many days span `span` (MODEL_SPANS) covers up to `now`, today's included: from 1 January for "year". */
export function spanDays(span, now = Date.now()) {
  if (span === 'year') {
    const d = new Date(now), first = new Date(d.getFullYear(), 0, 1);
    d.setHours(0, 0, 0, 0);
    return Math.round((d - first) / 86400000) + 1;
  }
  return Number(span) > 0 ? Number(span) : SHOWN_DAYS;
}

/**
 * The fresh tokens each model spent over the last `count` days (today's included), every machine and harness added
 * together, from the readings' per-model splits (`[fresh, cached, {model: fresh}]`): `[{ key, name, family, fresh }]`,
 * the busiest first, none that spent nothing.
 */
export function modelMix(byMachine, now = Date.now(), count = SHOWN_DAYS) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (count - 1));
  const from = start.getTime() / 1000, totals = new Map();
  for (const machine of Object.values(byMachine ?? {}))
    for (const hours of Object.values(machine ?? {}))
      for (const hour of Object.keys(hours ?? {})) {
        if (Number(hour) < from) continue;
        const value = hours[hour];
        if (!value?.[2]) continue;
        for (const [id, n] of Object.entries(value[2])) {
          const key = knownKey(id);
          if (key !== null && Number(n) > 0) totals.set(key, (totals.get(key) ?? 0) + Number(n));
        }
      }
  return [...totals].map(([key, fresh]) => ({ key, name: modelName(key), family: modelFamily(key), fresh })).sort((a, b) => b.fresh - a.fresh);
}

/**
 * Heights in whole px for parts of `values` stacked in a column `height` tall with `gap` px between them: each its share
 * of what the gaps leave, at least `least`, the biggest part taking what rounding and those minimums leave over, so they
 * always fill the column exactly, whatever the values.
 */
export function partHeights(values, height, gap = 2, least = 2) {
  const room = Math.max(0, height - gap * Math.max(0, values.length - 1));
  const total = values.reduce((n, v) => n + Math.max(0, v), 0) || 1;
  const parts = values.map(v => Math.max(least, Math.round(room * Math.max(0, v) / total)));
  const biggest = parts.indexOf(Math.max(...parts));
  if (biggest >= 0) parts[biggest] = Math.max(least, parts[biggest] + room - parts.reduce((n, h) => n + h, 0));
  return parts;
}
