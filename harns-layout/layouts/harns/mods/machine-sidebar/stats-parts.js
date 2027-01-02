/**
 * The stats parts as the desktop's Stats panel and the phone's Stats tab both show them: the catalogue their settings
 * list (STATS_PARTS), and for each part what to draw, as plain rows, words, shares and colours. Only the drawing is each
 * platform's own. `t` is the theme's colours, herdr's on the desktop and `useTheme().c` on the phone. A `detail` is what
 * the desktop shows in a tooltip and the phone on a tap.
 */
import { activityWeeks, yearTotal } from './activity.js';
import { gpuLoad } from './gpu-load.js';
import { MODEL_SPANS, SHOWN_DAYS, harnessTotals, modelMix, resetIn, spanDays, todayOf } from './stats.js';
import { HARNESSES, dailyUsage, dayKey, formatTokens } from './token-usage.js';
import { brightest, calmColor, overlay, rangeColor, remainingColor, seriesColor } from './tones.js';
import { current } from './usage.js';

/**
 * The parts, in the order they show: `title` heads the part, `label` and `about` are its switch in Settings (`touch`
 * says it for a phone, where there is no tooltip), `key` is the desktop's shared setting, and `on` whether it shows
 * until the person chooses.
 */
export const STATS_PARTS = [
  { id: 'today', key: 'harness.stats.today', title: 'Today', label: 'Today', on: true,
    about: 'Tokens so far, how many agents work and need you, and the last 14 days as columns with their average.' },
  { id: 'limits', key: 'harness.stats.limits', title: 'Limits left', label: 'Limits', on: true,
    about: "Each service's 5-hour and 7-day tokens left; when it resets is in the tooltip.",
    touch: "Each service's 5-hour and 7-day tokens left; tap one for when it resets." },
  { id: 'activity', key: 'harness.stats.activity', title: 'Activity', label: 'Activity', on: true,
    about: "Tokens per day as squares over the weeks that fit, with the year's total." },
  { id: 'models', key: 'harness.stats.models', title: 'Models', label: 'Models', on: true,
    about: "Which models the last 14 days' tokens went to, local ones included, every harness and machine together." },
  { id: 'machines', key: 'harness.stats.machines', title: 'Machines', label: 'Machines', on: true,
    about: "Each machine's agents, and its CPU, memory and GPU while it's connected." },
  { id: 'containers', key: 'harness.stats.containers', title: 'Containers', label: 'Containers', on: false,
    about: "Each machine's running Docker containers, read every 30 s while this is on." },
  { id: 'week', key: 'harness.stats.week', title: 'This week by harness', label: 'This week by harness', on: false,
    about: "Each harness's tokens over the last seven days." },
];

/** Whether `part` (of STATS_PARTS) shows, given its saved setting: its default until that is true or false. */
export const partOn = (part, saved) => (typeof saved === 'boolean' ? saved : part.on);

/** The ways the Models part can draw, as Settings offers them, the default first. */
export const MODEL_STYLES = [
  { id: 'column', name: 'Column', about: "One tall column split by model, and beside it each model's share and tokens." },
  { id: 'bars', name: 'Ranked bars', about: 'A line per model: its name, a bar against the busiest, and its share.' },
];

/** The saved Models style, or the default for anything that isn't one. */
export const modelStyle = saved => (MODEL_STYLES.some(s => s.id === saved) ? saved : MODEL_STYLES[0].id);

const SPAN_LABELS = { 14: '14 days', 30: '30 days', year: 'This year' };

/** The Models part's span button for the saved span (the first of MODEL_SPANS unless it is one): `{span, label, next, hint}`. */
export function modelSpanView(saved) {
  const span = MODEL_SPANS.includes(String(saved ?? '')) ? String(saved) : MODEL_SPANS[0];
  const next = MODEL_SPANS[(MODEL_SPANS.indexOf(span) + 1) % MODEL_SPANS.length];
  return { span, label: SPAN_LABELS[span], next, hint: `Show ${SPAN_LABELS[next].toLowerCase()}` };
}

/** The services Limits shows, each with the program whose mark stands for it. */
export const SERVICES = [
  { id: 'Claude', name: 'Claude Code', program: 'claude-code' },
  { id: 'Codex', name: 'Codex', program: 'codex' },
  { id: 'Antigravity', name: 'Antigravity', program: 'antigravity' },
  { id: 'OpenCode', name: 'OpenCode', program: 'opencode' },
];

/** How often the Containers part reads each machine's containers, in ms. */
export const CONTAINERS_EVERY = 30000;

/** How many models the Models part names before the rest fold into "Other". */
export const SHOWN_MODELS = 6;

const FAMILY_SERIES = { anthropic: 'claude', openai: 'codex', deepseek: 'opencode', other: 'pi', google: 'antigravity' };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const percent = value => (value == null ? '–' : `${Math.round(value)}%`);
const clamp = value => Math.max(0, Math.min(100, value));

/**
 * The figures worked out from `hours` (every machine's slots), kept in `memo` (what the last call returned) and worked
 * out again only when a new reading lands (`at`, anything that changes with it) or the day turns: adding up a year of every machine's quarter hours on
 * each redraw takes longer than herdr gives a render. The shown days are added up once, and today's figures and the
 * week by harness taken from them, as todayStats and weekByHarness would give them.
 */
export function tokenFigures(memo, hours, at, now = Date.now()) {
  const day = dayKey(now);
  if (memo && memo.at === at && memo.day === day) return memo;
  const days = dailyUsage(hours, now, SHOWN_DAYS);
  return { at, day, hours, now, today: todayOf(days), days, week: harnessTotals(days.slice(-7)), models: {} };
}

/** The model mix of `figures` (tokenFigures) over `span`, worked out once a span. */
export function modelsOver(figures, span) {
  return (figures.models[span] ??= modelMix(figures.hours, figures.now, spanDays(span, figures.now)));
}

/**
 * Today: its four `figures` (the tokens so far, the shown days' average, how many agents work and how many need the
 * person: `counts`, from agentCounts), and the days as `bars`, each its `share` of the busiest, with `from` and `to`
 * captioning the first and last.
 */
export function todayView(t, figures, counts) {
  const { today, average } = figures.today, days = figures.days;
  const top = Math.max(1, ...days.map(d => d.fresh));
  const label = d => { const day = new Date(d.start); return `${WEEKDAYS[day.getDay()]} ${day.getDate()}`; };
  return {
    figures: [
      { id: 'today', value: formatTokens(today), label: 'so far', color: t.foreground },
      { id: 'average', value: formatTokens(average), label: `${SHOWN_DAYS}-day avg`, color: t.muted },
      { id: 'working', value: String(counts.working), label: 'working', color: t.working ?? t.accent },
      { id: 'blocked', value: String(counts.blocked), label: 'need you', color: counts.blocked ? t.blocked : t.foreground },
    ],
    bars: days.map(d => ({
      key: d.key, share: d.fresh / top, today: d.today, color: d.today ? brightest(t) : t.muted,
      opacity: d.today ? 1 : d.fresh ? 0.45 : 0.25, detail: `${label(d)}: ${formatTokens(d.fresh)} tokens`,
    })),
    from: label(days[0]), to: 'today',
  };
}

/**
 * Limits left: a row per service some machine has, from `usage` (`{service: reading}`), with its two windows, each the
 * share `left` (null when unknown), as `text`, its colour, and when it resets in its `detail`; `error` is why a
 * service couldn't be read, else null.
 */
export function limitsView(t, usage, now = Date.now() / 1000) {
  return SERVICES.filter(s => usage?.[s.id] && usage[s.id].error !== 'Not installed').map(s => {
    const window = (name, label) => {
      const limit = current(usage[s.id][name], now);
      const left = Number.isFinite(limit?.used) ? clamp(100 - limit.used) : null;
      const reset = resetIn(limit?.resetsAt, now);
      return {
        label, left, text: percent(left), color: left == null ? null : remainingColor(t, left),
        detail: `${s.id} ${label}: ${left == null ? 'unavailable' : `${Math.round(left)}% left`}${reset ? ` · resets ${reset}` : ''}`,
      };
    };
    return { ...s, error: usage[s.id].error ?? null, windows: [window('fiveHour', '5h'), window('sevenDay', '7d')] };
  });
}

/** An activity square's colour: `raised` for an empty day, four steps from `surface` to the accent for busier ones. */
export const activityColor = (t, day) => (day.level ? overlay(t.accent, t.surface, day.level / 4) : t.raised);

/** An activity square's detail, "Mon 8 Dec: 2.8M tokens", spelled out by hand: herdr's scripts have no `Intl` for dates. */
export function activityDetail(day) {
  const d = new Date(day.start);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}: ${day.tokens ? `${formatTokens(day.tokens)} tokens` : 'no activity'}`;
}

/**
 * Activity: `count` weeks of the days `kept` (activityWeeks) and the year's total as the part's `note`, kept in `memo`
 * (what the last call returned) and worked out again only when the days, the width or the date changes.
 */
export function activityView(memo, kept, count, now = Date.now()) {
  const day = dayKey(now);
  if (memo && memo.kept === kept && memo.day === day && memo.count === count) return memo;
  return { kept, day, count, ...activityWeeks(kept, count, now), note: `${formatTokens(yearTotal(kept, now))} this year` };
}

/**
 * The colour of each of `models` (modelMix's), by its maker so it doesn't change with its rank: the harness colour that
 * maker goes with (seriesColor, so a theme's own series wins), its second and later models in lighter steps of it over
 * the surface; anything past SHOWN_MODELS in `dim`, as "Other".
 */
export function modelColors(t, models) {
  const seen = {};
  return models.map((m, i) => {
    if (i >= SHOWN_MODELS) return t.dim;
    const harness = HARNESSES.findIndex(h => h.id === FAMILY_SERIES[m.family]);
    const step = seen[m.family] = (seen[m.family] ?? -1) + 1;
    const base = seriesColor(t, HARNESSES[harness].color, harness);
    return step ? overlay(base, t.surface, Math.max(0.35, 1 - step * 0.25)) : base;
  });
}

/**
 * Models: a row per model of `models` (modelsOver), the busiest first, in at most `lines` rows, the rest folded into
 * "Other": its name, colour, `share` of all the tokens and `tokens` as text, and `width`, its bar's percentage of the
 * busiest row's. `empty` says so when there is none.
 */
export function modelsView(t, models, lines = SHOWN_MODELS + 1) {
  const total = models.reduce((n, m) => n + m.fresh, 0);
  const colors = modelColors(t, models);
  const other = fresh => ({ key: 'other', name: 'Other', fresh, color: t.dim });
  const sum = list => list.reduce((n, m) => n + m.fresh, 0);
  let rows = models.slice(0, SHOWN_MODELS).map((m, i) => ({ ...m, color: colors[i] }));
  const rest = sum(models.slice(SHOWN_MODELS));
  if (rest) rows.push(other(rest));
  if (lines < rows.length) rows = [...rows.slice(0, lines - 1), other(sum(rows.slice(lines - 1)))];
  const top = rows[0]?.fresh || 1;
  return {
    empty: models.length ? null : 'No model named in this span yet.',
    rows: rows.map(m => {
      const share = `${Math.max(1, Math.round(100 * m.fresh / total))}%`, tokens = formatTokens(m.fresh);
      return { ...m, share, tokens, width: Math.max(2, 100 * m.fresh / top), detail: `${m.name}: ${share} · ${tokens} tokens` };
    }),
  };
}

/** A machine as the parts name it: its own name, or for this computer (`name` null) `local`. */
const hostName = (name, local) => name ?? local ?? 'This computer';

/**
 * Machines, from `rows` (machineRows): how many are online as the part's `note`, and each machine's name, agents in
 * words and meters: `cpu`, `mem` and `gpu` (its busiest, null where it has none), each its `value` (null when
 * unknown), bar `width`, colour and `text` (`short`: at least two digits, for a column of them). `isLocal` marks this
 * computer, named `local`.
 */
export function machinesView(t, rows, local) {
  const meter = (label, value) => ({
    label, value, width: value == null ? 0 : clamp(value), color: value == null ? null : rangeColor(t, value / 100), text: percent(value),
    short: value == null ? '–' : `${String(Math.round(value)).padStart(2, '0')}%`, detail: `${label}: ${value == null ? 'unavailable' : percent(value)}`,
  });
  return {
    note: `${rows.filter(r => r.online).length} of ${rows.length} online`,
    rows: rows.map(r => {
      const loads = r.gpu.map(line => gpuLoad(line).load).filter(Number.isFinite);
      const busy = [r.working && `${r.working} working`, r.blocked && `${r.blocked} need you`].filter(Boolean).join(' · ');
      const name = hostName(r.name, local);
      const agents = r.online ? `${r.agents} agent${r.agents === 1 ? '' : 's'}${busy ? ` · ${busy}` : ''}` : 'offline';
      return {
        key: r.key, name, isLocal: !r.name, online: r.online, agents, agentsColor: r.blocked ? t.blocked : t.dim,
        nameColor: r.online ? t.foreground : t.dim, dotColor: r.online ? t.accent : t.border, detail: `${name}: ${agents}`,
        cpu: meter('cpu', r.cpu), mem: meter('mem', r.memory), gpu: loads.length ? meter('gpu', Math.max(...loads)) : null,
      };
    }),
  };
}

/**
 * Containers, from `reads` (`[{name, ...readContainers}]`, with a `key` where names can repeat; null before the first reading): each machine with Docker, how
 * many run and how many are unhealthy (or that Docker couldn't be read, Docker's words in `detail`), and its containers,
 * each with its dot's colour, how long it's been up and its image as `detail`. `message` stands in for the list when
 * there is none to show; `note` is how many run in all.
 */
export function containersView(t, reads, local) {
  const found = (reads ?? []).filter(m => !m.missing);
  if (!found.length) return { note: null, message: reads ? 'No machine here has Docker.' : 'Reading…', machines: [] };
  const dot = c => (c.health === 'unhealthy' ? t.blocked : c.health === 'starting' ? t.working ?? t.accent : calmColor(t));
  return {
    note: `${found.reduce((n, m) => n + (m.list?.length ?? 0), 0)} running`, message: null,
    machines: found.map(m => {
      const list = m.error ? [] : m.list, sick = list.filter(c => c.health === 'unhealthy').length;
      return {
        key: m.key ?? m.name ?? 'local', name: hostName(m.name, local), isLocal: !m.name, detail: m.error ?? null,
        summary: m.error ? "can't read Docker" : `${list.length} running${sick ? ` · ${sick} unhealthy` : ''}`,
        summaryColor: m.error || sick ? t.blocked : t.dim,
        rows: list.map(c => ({ key: c.name, name: c.name, up: c.up, color: dot(c), detail: c.image })),
      };
    }),
  };
}

/** This week by harness: each harness of `week` (weekByHarness) with its tokens as text, colour and bar `width` against the busiest. */
export function weekView(t, week) {
  const top = week[0]?.fresh || 1;
  return week.map(h => ({ id: h.id, name: h.name, tokens: formatTokens(h.fresh), width: Math.max(2, 100 * h.fresh / top), color: seriesColor(t, h.color, h.index) }));
}
