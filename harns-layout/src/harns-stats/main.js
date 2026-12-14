import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, exec, layout, machines, run, setShared, shared, terminals } from "herdr";
import { theme } from "./desktop-theme.js";
import { find } from "./layout.js";
import { HARNESSES, dailyUsage, dayKey, formatTokens } from "./token-usage.js";
import { activityWeeks, weeksThatFit, yearTotal } from "./activity.js";
import { activityChart } from "./activity-chart.js";
import { MODEL_SPANS, SHOWN_DAYS, agentCounts, machineRows, modelMix, partForms, partHeights, readContainers, resetIn, spanDays, todayStats, weekByHarness } from "./stats.js";
import { gpuLoad } from "./gpus.js";
import { current } from "./usage.js";
import { brightest, calmColor, overlay, rangeColor, remainingColor, seriesColor } from "./tones.js";

const PAD = 16;
const SQUARE = { regular: 12, compact: 8 };
const GAP = { regular: 3, compact: 2 };
const DAY_BARS = { regular: 80, compact: 32 };
const HEAD = 48;
const CONTAINERS_EVERY = 30000;
const FAMILY_SERIES = { anthropic: "claude", openai: "codex", deepseek: "opencode", other: "pi", google: "antigravity" };
const SHOWN_MODELS = 6;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SERVICES = [["Claude", "Claude Code", "icons/claude.svg"], ["Codex", "Codex", "brand-assets/chatgpt-knot.svg"], ["Antigravity", "Antigravity", "icons/antigravity.svg"]];

export default class Stats extends View {
  /**
   * Hides the right sidebar it fills when harns's Settings turn the panel off, and redraws every five seconds for the
   * agents and resets (reading the containers the first time their part is on); reads the containers again every 30 s.
   */
  init(_props, cx) {
    if (shared("harness.stats") === false) run("layout.hide", { id: "right" });
    this.containerReads = {};
    cx.timer.every(5000, cx => { if (!this.containersAt) this.readAllContainers(cx); cx.notify(); });
    cx.timer.every(CONTAINERS_EVERY, cx => this.readAllContainers(cx));
  }

  /**
   * Reads the running containers of every connected machine (readContainers) while the Containers part is on, all at
   * once; a machine that's gone keeps nothing.
   */
  readAllContainers(cx) {
    if (shared("harness.stats.containers") !== true || this.containersBusy) return;
    this.containersBusy = true;
    const list = machines().filter(m => m.layout === "ready");
    cx.spawn(async cx => {
      try {
        const read = await Promise.all(list.map(m => readContainers(exec, m.name ?? null)));
        this.containerReads = Object.fromEntries(list.map((m, i) => [m.name ?? "@local", { ...read[i], name: m.name ?? null }]));
        this.containersAt = Date.now();
      } finally { this.containersBusy = false; cx.notify(); }
    });
  }

  /**
   * A titled part of the panel: an equal share of the sidebar's height (never less than it needs), with its title in small
   * capitals (an optional note at the right, after the token icon with `tokens`) just above its body, both at the top of the share and the room left under
   * them; no rule between parts.
   */
  section(t, title, note, body, tokens = false) {
    return v_flex().w_full().flex_1().flex_shrink_0().gap(10).px(PAD).pt(12).pb(12)
      .child(h_flex().w_full().flex_none().items_center()
        .child(div().flex_1().text_size(10.5).font_semibold().text_color(t.dim).child(title.toUpperCase()))
        .when(Boolean(note), el => el.child(h_flex().gap(4).items_center().text_size(10.5).text_color(t.dim)
          .when(tokens, el => el.child(svg("mods/harns-stats/icons/coins.svg").size(11))).child(note))))
      .child(body);
  }

  /**
   * Today: the tokens spent so far, the average of the days the columns under them show (SHOWN_DAYS, today's included),
   * and how many agents and sub-agents work and how many need you (agentCounts); then those days (days), their columns
   * shorter in the compact form.
   */
  today(t, hours, form) {
    const { today, average } = this.tokens(hours).today;
    const { working, blocked } = agentCounts(agents(), terminals());
    const stat = (value, label, color) => v_flex().gap(2)
      .child(div().text_size(20).text_color(color ?? t.foreground).child(value))
      .child(div().text_size(10.5).text_color(t.dim).child(label));
    return this.section(t, "Today", null, v_flex().w_full().gap(16)
      .child(h_flex().w_full().justify_between()
        .child(stat(formatTokens(today), "so far"))
        .child(stat(formatTokens(average), `${SHOWN_DAYS}-day avg`, t.muted))
        .child(stat(String(working), "working", t.working ?? t.accent))
        .child(stat(String(blocked), "need you", blocked ? t.blocked : t.foreground)))
      .child(this.days(t, hours, DAY_BARS[form])));
  }

  /**
   * Limits left: two lines per service a machine has (shared `machine.usage`, read by the status bar), one in the compact
   * form: its mark and name, then its 5-hour and 7-day windows side by side, each a small 5h or 7d, a bar draining to
   * the share left in the theme's range colours and that share, with which window and when it resets in its tooltip.
   */
  limits(t, form) {
    const usage = shared("machine.usage") ?? {};
    const shown = SERVICES.filter(([id]) => usage[id] && usage[id].error !== "Not installed");
    if (!shown.length) return null;
    const window = (id, windowName, label) => {
      const limit = current(usage[id]?.[windowName]);
      const used = Number.isFinite(limit?.used) ? limit.used : null;
      const left = used == null ? null : Math.max(0, Math.min(100, 100 - used));
      const reset = resetIn(limit?.resetsAt);
      return h_flex().id(`limit-${id}-${label}`).flex_1().min_w(0).gap(5).items_center()
        .tooltip(`${id} ${label}: ${left == null ? "unavailable" : `${Math.round(left)}% left`}${reset ? ` · resets ${reset}` : ""}`)
        .child(div().flex_none().text_size(9.5).text_color(t.dim).child(label))
        .child(div().flex_1().min_w(0).h(5).rounded(3).bg(t.border)
          .when(left != null, el => el.child(div().w(`${left}%`).h(5).rounded(3).bg(remainingColor(t, left)))))
        .child(div().w(28).flex_none().text_size(10.5).text_color(t.muted).child(left == null ? "–" : `${Math.round(left)}%`));
    };
    const label = (name, mark) => h_flex().gap(6).items_center().child(svg(mark).size(12).flex_none().text_color(t.muted))
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(name));
    const windows = id => [window(id, "fiveHour", "5h"), window(id, "sevenDay", "7d")];
    return this.section(t, "Limits left", null, form === "compact"
      ? v_flex().w_full().gap(9).children(shown.map(([id, name, mark]) => h_flex().w_full().gap(10).items_center()
        .child(label(name, mark).w(96).flex_none()).children(windows(id))))
      : v_flex().w_full().gap(12).children(shown.map(([id, name, mark]) => v_flex().w_full().gap(6)
        .child(label(name, mark)).child(h_flex().w_full().gap(14).items_center().children(windows(id))))));
  }

  /**
   * Activity: the days the sidebar keeps (shared `usage.activity`), as many weeks as fit the panel, under the year's
   * total so far; smaller squares, so more weeks, in the compact form.
   */
  activity(t, width, form) {
    const count = weeksThatFit(width, SQUARE[form], GAP[form]);
    const kept = shared("usage.activity");
    const today = dayKey(Date.now());
    if (this.chart?.kept !== kept || this.chart.today !== today || this.chart.count !== count) {
      this.chart = { kept, today, count, ...activityWeeks(kept, count) };
    }
    return this.section(t, "Activity", `${formatTokens(yearTotal(kept))} this year`,
      activityChart(t, this.chart, { square: SQUARE[form], gap: GAP[form], total: false }), true);
  }

  /**
   * The last SHOWN_DAYS days' totals as columns `HEIGHT` tall, today's in the theme's brightest, each day's total in its tooltip; under them
   * the first day and "today".
   */
  days(t, hours, HEIGHT) {
    const days = this.tokens(hours).days;
    const top = Math.max(1, ...days.map(d => d.fresh));
    const label = d => { const day = new Date(d.start); return `${WEEKDAYS[day.getDay()]} ${day.getDate()}`; };
    return v_flex().w_full().gap(6)
      .child(h_flex().w_full().h(HEIGHT).gap(4).items_end().children(days.map(d => div().id(`day-${d.key}`).flex_1().rounded_t(2)
        .h(Math.max(2, Math.round(HEIGHT * d.fresh / top))).bg(d.today ? brightest(t) : t.muted).opacity(d.today ? 1 : d.fresh ? 0.45 : 0.25)
        .tooltip(`${label(d)}: ${formatTokens(d.fresh)} tokens`))))
      .child(h_flex().w_full().justify_between().text_size(9.5).text_color(t.dim).child(div().child(label(days[0]))).child(div().child("today")));
  }

  /**
   * Machines: two lines per machine (machineRows), or in the compact form one with no dot (offline reads as such), its
   * shares as two-digit text at the right (gpu, where it has one, before cpu and mem, which all have) and its agents in
   * the tooltip: its icon and name, a dot in the accent while connected, and its
   * agents, how many work and how many need you; then its CPU, memory and (where it has one) busiest GPU as small bars
   * labelled cpu, mem and gpu, as Limits draws its windows, each share in the tooltip; the gpu column stays empty on a
   * machine without one, so the bars line up down the list.
   */
  machines(t, form) {
    const rows = machineRows(machines(), agents(), terminals(), shared("machine.stats"));
    if (!rows.length) return null;
    const meter = (key, label, value) => h_flex().id(`machine-${key}-${label}`).flex_1().min_w(0).gap(5).items_center()
      .tooltip(`${label}: ${value == null ? "unavailable" : `${Math.round(value)}%`}`)
      .child(div().flex_none().text_size(9.5).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).h(5).rounded(3).bg(t.border)
        .when(value != null, el => el.child(div().w(`${Math.max(0, Math.min(100, value))}%`).h(5).rounded(3).bg(rangeColor(t, value / 100)))))
      .child(div().w(28).flex_none().text_size(10.5).text_color(t.muted).child(value == null ? "–" : `${Math.round(value)}%`));
    const online = rows.filter(r => r.online).length;
    return this.section(t, "Machines", `${online} of ${rows.length} online`, v_flex().w_full().gap(12).children(rows.map(r => {
      const loads = r.gpu.map(line => gpuLoad(line).load).filter(Number.isFinite);
      const gpu = loads.length ? Math.max(...loads) : null;
      const name = r.name ?? shared("machine.local-label") ?? "This computer";
      const busy = [r.working && `${r.working} working`, r.blocked && `${r.blocked} need you`].filter(Boolean).join(" · ");
      const agentsText = r.online ? `${r.agents} agent${r.agents === 1 ? "" : "s"}${busy ? ` · ${busy}` : ""}` : "offline";
      if (form === "compact") {
        const figure = (label, value) => h_flex().w(48).flex_none().justify_end().gap(3).child(div().text_color(t.dim).child(label)).child(div().text_color(t.muted).child(value == null ? "–" : `${String(Math.round(value)).padStart(2, "0")}%`));
        return h_flex().id(`machine-${r.key}`).w_full().gap(6).items_center().tooltip(`${name}: ${agentsText}`)
          .child(svg(r.name ? "mods/harns-stats/icons/hard-drive.svg" : "mods/harns-stats/icons/monitor.svg").size(12).flex_none().text_color(t.muted))
          .child(div().min_w(0).truncate().text_size(11.5).text_color(r.online ? t.foreground : t.dim).child(name))
          .child(div().flex_1())
          .child(r.online
            ? h_flex().flex_none().gap(2).text_size(10.5).child(gpu != null ? figure("gpu", gpu) : div().w(48).flex_none()).child(figure("cpu", r.cpu)).child(figure("mem", r.memory))
            : div().flex_none().text_size(10.5).text_color(t.dim).child("offline"));
      }
      return v_flex().w_full().gap(6)
        .child(h_flex().w_full().gap(6).items_center()
          .child(svg(r.name ? "mods/harns-stats/icons/hard-drive.svg" : "mods/harns-stats/icons/monitor.svg").size(12).flex_none().text_color(t.muted))
          .child(div().min_w(0).truncate().text_size(11.5).text_color(r.online ? t.foreground : t.dim).child(name))
          .child(div().size(6).flex_none().rounded(3).bg(r.online ? t.accent : t.border))
          .child(div().flex_1())
          .child(div().flex_none().text_size(10.5).text_color(r.blocked ? t.blocked : t.dim)
            .child(agentsText)))
        .when(r.online, el => el.child(h_flex().w_full().gap(14).items_center()
          .child(meter(r.key, "cpu", r.cpu)).child(meter(r.key, "mem", r.memory))
          .child(gpu != null ? meter(r.key, "gpu", gpu) : div().flex_1())));
    })));
  }

  /**
   * The colour of each of `models` (modelMix's), by its maker so it doesn't change with its rank: the harness colour that
   * maker goes with (seriesColor, so a theme's own series wins), its second and later models in lighter steps of it over
   * the sidebar; anything past SHOWN_MODELS in `dim`, as "Other".
   */
  modelColors(t, models) {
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
   * Models: which models the chosen span's fresh tokens went to (modelMix; the button in its heading steps through 14
   * days, 30 days and the year), every machine and harness together, a line per
   * model, as many as its share of the height (`room`) holds, the rest folded into "Other", in a body that keeps that
   * height whichever span shows, so the panel doesn't move when the span changes. In the style harns's Settings pick
   * (`harness.stats.models-style`): a column split by model (2 px apart) beside a legend of each one's colour, name,
   * share and tokens (the default), or ranked bars, each model's name, a bar against the busiest and its share.
   */
  models(t, hours, form, room) {
    const all = this.modelsFor(hours), span = this.modelSpan();
    const labels = { 14: "14 days", 30: "30 days", year: "This year" };
    const next = MODEL_SPANS[(MODEL_SPANS.indexOf(span) + 1) % MODEL_SPANS.length];
    const spanButton = div().id("models-span").px(6).mr(-6).h(18).flex().items_center().rounded(5).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(`Show ${labels[next].toLowerCase()}`)
      .on_click((_e, cx) => { setShared("harness.stats.models-span", next); cx.notify(); }).child(labels[span]);
    if (!all.length) return this.section(t, "Models", spanButton, div().text_size(11).text_color(t.dim).child("No model named in this span yet."));
    const total = all.reduce((n, m) => n + m.fresh, 0);
    const colors = this.modelColors(t, all);
    const shown = all.slice(0, SHOWN_MODELS).map((m, i) => ({ ...m, color: colors[i] }));
    const rest = all.slice(SHOWN_MODELS).reduce((n, m) => n + m.fresh, 0);
    if (rest) shown.push({ key: "other", name: "Other", fresh: rest, color: t.dim });
    const share = n => `${Math.max(1, Math.round(100 * n / total))}%`;
    const fit = Number.isFinite(room) ? Math.max(1, Math.min(SHOWN_MODELS + 1, Math.floor((room - HEAD) / 18))) : SHOWN_MODELS + 1;
    const footprint = fit * 18 - 4;
    const rows = fit >= shown.length ? shown : [...shown.slice(0, fit - 1), { key: "other", name: "Other", color: t.dim,
      fresh: shown.slice(fit - 1).reduce((n, m) => n + m.fresh, 0) }];
    const tip = m => `${m.name}: ${share(m.fresh)} · ${formatTokens(m.fresh)} tokens`;
    if (shared("harness.stats.models-style") === "bars") {
      const top = rows[0]?.fresh || 1;
      return this.section(t, "Models", spanButton, v_flex().w_full().h(footprint).gap(4).children(rows.map(m => h_flex().id(`model-${m.key}`).w_full().h(14).gap(8).items_center().tooltip(tip(m))
        .child(div().w(116).flex_none().truncate().text_size(11).text_color(t.muted).child(m.name))
        .child(div().flex_1().min_w(0).h(6).child(div().h(6).rounded(3).bg(m.color).w(`${Math.max(2, 100 * m.fresh / top)}%`)))
        .child(div().w(30).flex_none().text_size(10.5).text_color(t.muted).child(share(m.fresh))))));
    }
    const height = rows.length * 18 - 4, parts = partHeights(rows.map(m => m.fresh), height, 2, 2);
    return this.section(t, "Models", spanButton, h_flex().w_full().h(footprint).gap(14).items_start()
      .child(v_flex().w(12).h(height).flex_none().gap(2).children(rows.map((m, i) => div().id(`model-part-${m.key}`).w_full().flex_none().rounded(2).bg(m.color)
        .h(parts[i]).tooltip(tip(m)))))
      .child(v_flex().flex_1().min_w(0).gap(4).children(rows.map(m => h_flex().w_full().h(14).gap(8).items_center()
        .child(div().size(8).flex_none().rounded(2).bg(m.color))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(m.name))
        .child(div().w(34).flex_none().text_right().text_size(10.5).text_color(t.muted).child(share(m.fresh)))
        .child(div().w(44).flex_none().text_right().text_size(10.5).text_color(t.dim).child(formatTokens(m.fresh)))))));
  }

  /**
   * Containers: the running containers of each machine that has Docker, grouped under its name, each a dot (in
   * `blocked` while unhealthy, the working colour while its health check starts), its name and how long it's been up,
   * its image in the tooltip; compact, one line per machine with how many run and how many are unhealthy. A machine
   * whose Docker can't be read says so, the reason in the tooltip.
   */
  containers(t, form) {
    const machinesWith = Object.values(this.containerReads ?? {}).filter(m => !m.missing);
    if (!this.containersAt) return this.section(t, "Containers", null, div().text_size(11).text_color(t.dim).child("Reading…"));
    if (!machinesWith.length) return this.section(t, "Containers", null, div().text_size(11).text_color(t.dim).child("No machine here has Docker."));
    const total = machinesWith.reduce((n, m) => n + (m.list?.length ?? 0), 0);
    const host = m => m.name ?? shared("machine.local-label") ?? "This computer";
    const icon = m => svg(m.name ? "mods/harns-stats/icons/hard-drive.svg" : "mods/harns-stats/icons/monitor.svg").size(12).flex_none().text_color(t.muted);
    const summary = m => {
      if (m.error) return "can't read Docker";
      const sick = m.list.filter(c => c.health === "unhealthy").length;
      return `${m.list.length} running${sick ? ` · ${sick} unhealthy` : ""}`;
    };
    const head = m => h_flex().id(`containers-${m.name ?? "local"}`).w_full().gap(6).items_center().when(Boolean(m.error), el => el.tooltip(m.error))
      .child(icon(m)).child(div().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(host(m))).child(div().flex_1())
      .child(div().flex_none().text_size(10.5).text_color(m.error || m.list.some(c => c.health === "unhealthy") ? t.blocked : t.dim).child(summary(m)));
    const dot = c => (c.health === "unhealthy" ? t.blocked : c.health === "starting" ? t.working ?? t.accent : calmColor(t));
    const row = (m, c) => h_flex().id(`container-${m.name ?? "local"}-${c.name}`).w_full().pl(18).gap(8).items_center().tooltip(c.image)
      .child(div().size(6).flex_none().rounded(3).bg(dot(c)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(c.name))
      .child(div().flex_none().text_size(10).text_color(t.dim).child(c.up));
    return this.section(t, "Containers", `${total} running`, form === "compact"
      ? v_flex().w_full().gap(8).children(machinesWith.map(head))
      : v_flex().w_full().gap(10).children(machinesWith.map(m => v_flex().w_full().gap(5).child(head(m)).children((m.list ?? []).map(c => row(m, c))))));
  }

  /** This week by harness: each harness's tokens over seven days as a bar against the busiest, the busiest first. */
  week(t, hours) {
    const rows = this.tokens(hours).week;
    if (!rows.length) return null;
    const top = rows[0].fresh;
    return this.section(t, "This week by harness", null, v_flex().w_full().gap(7).children(rows.map(h => h_flex().w_full().gap(8).items_center()
      .child(div().w(80).flex_none().text_size(11).text_color(t.muted).child(h.name))
      .child(div().flex_1().min_w(0).h(6).child(div().w(`${Math.max(2, 100 * h.fresh / top)}%`).h(6).rounded(3).bg(seriesColor(t, h.color, h.index))))
      .child(div().w(44).flex_none().text_size(10.5).text_color(t.foreground).child(formatTokens(h.fresh))))));
  }

  /**
   * Today's figures, the shown days, the week by harness and the model mix from `hours` (shared `usage.tokens`'s), worked out once a
   * reading and again only when a new one lands or the day turns: adding up a year of every machine's quarter hours on
   * each redraw takes longer than herdr gives a render.
   */
  tokens(hours) {
    const at = shared("usage.tokens")?.at ?? null, day = dayKey(Date.now());
    if (this.tokenMemo?.at !== at || this.tokenMemo.day !== day) {
      this.tokenMemo = { at, day, today: todayStats(hours), days: dailyUsage(hours, Date.now(), SHOWN_DAYS), week: weekByHarness(hours), models: {} };
    }
    return this.tokenMemo;
  }

  /** The span the Models part covers (`harness.stats.models-span`, one of MODEL_SPANS), 14 days unless chosen. */
  modelSpan() {
    const span = String(shared("harness.stats.models-span") ?? "");
    return MODEL_SPANS.includes(span) ? span : MODEL_SPANS[0];
  }

  /** The model mix over the chosen span (modelSpan), worked out once a reading per span, as the other figures are. */
  modelsFor(hours) {
    const memo = this.tokens(hours), span = this.modelSpan();
    return (memo.models[span] ??= modelMix(hours, Date.now(), spanDays(span)));
  }

  /**
   * The heights the Models part needs, the same whichever span it shows so switching span moves nothing: regular, a line
   * for each model it can list and "Other"; compact, three.
   */
  modelHeights() {
    return { id: "models", regular: HEAD + (SHOWN_MODELS + 1) * 18, compact: HEAD + 3 * 18 };
  }

  /**
   * The heights the Containers part needs: regular, every machine's line and a line per container; compact, a line per
   * machine.
   */
  containerHeights() {
    const shown = Object.values(this.containerReads ?? {}).filter(m => !m.missing);
    const lines = shown.reduce((n, m) => n + 1 + (m.list?.length ?? 0), 0);
    return { id: "containers", regular: HEAD + Math.max(1, lines) * 18 + Math.max(0, shown.length - 1) * 10, compact: HEAD + Math.max(1, shown.length) * 16 + Math.max(0, shown.length - 1) * 8 };
  }

  /**
   * The right sidebar's body, under its header (harns-tabs): the parts harns's Settings turn on (all but the week by
   * harness unless chosen), each regular or compact as its equal share of the measured height holds it (partForms),
   * scrolling past that; with none on, where to turn them on.
   */
  render() {
    const t = theme();
    const hours = shared("usage.tokens")?.hours ?? null;
    const root = layout();
    const designWidth = (find(root, "right")?.size?.px ?? 340) - (find(root, "right-divider")?.size?.px ?? 0);
    const width = designWidth - 2 * PAD;
    const on = (key, optIn = false) => (optIn ? shared(key) === true : shared(key) !== false);
    const usage = shared("machine.usage") ?? {};
    const services = SERVICES.filter(([id]) => usage[id] && usage[id].error !== "Not installed").length;
    const hosts = machines().length;
    const stack = (n, regularRow, compactRow, regularGap, compactGap) => ({
      regular: HEAD + n * regularRow + Math.max(0, n - 1) * regularGap, compact: HEAD + n * compactRow + Math.max(0, n - 1) * compactGap,
    });
    const chosen = [
      on("harness.stats.today") && { id: "today", regular: HEAD + 80 + DAY_BARS.regular, compact: HEAD + 80 + DAY_BARS.compact },
      on("harness.stats.limits") && services && { id: "limits", ...stack(services, 36, 16, 12, 9) },
      on("harness.stats.activity") && { id: "activity", regular: HEAD + 7 * SQUARE.regular + 6 * GAP.regular, compact: HEAD + 7 * SQUARE.compact + 6 * GAP.compact },
      on("harness.stats.models") && this.modelHeights(),
      on("harness.stats.machines") && hosts && { id: "machines", ...stack(hosts, 36, 16, 12, 8) },
      on("harness.stats.containers", true) && this.containerHeights(),
      on("harness.stats.week", true) && { id: "week", regular: HEAD + 120, compact: HEAD + 120 },
    ].filter(Boolean);
    const forms = partForms(chosen, this.height ?? Infinity);
    const draw = { today: f => this.today(t, hours, f), limits: f => this.limits(t, f), activity: f => this.activity(t, width, f), machines: f => this.machines(t, f), containers: f => this.containers(t, f), models: f => this.models(t, hours, f, (this.height ?? Infinity) / chosen.length), week: () => this.week(t, hours) };
    const parts = chosen.map(p => draw[p.id](forms[p.id])).filter(Boolean);
    return v_flex().size_full().min_h(0).bg(t.surface).text_color(t.foreground)
      .on_size_change((size, cx) => {
        const height = size.width > 0 ? size.height * designWidth / size.width : null;
        if (height && Math.abs(height - (this.height ?? 0)) > 4) { this.height = height; cx.notify(); }
      })
      .child(v_flex().id("stats-scroll").flex_1().min_h(0).overflow_y_scroll().children(parts)
        .when(!parts.length, el => el.child(div().p(PAD).text_size(12).text_color(t.dim).child("Nothing chosen to show. Pick parts in harns's Settings → Stats panel."))));
  }
}
