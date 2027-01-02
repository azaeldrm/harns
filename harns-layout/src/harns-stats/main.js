import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, exec, layout, machines, run, setShared, shared, terminals } from "herdr";
import { theme } from "./desktop-theme.js";
import { steady } from "./steady.js";
import { find } from "./layout.js";
import { weeksThatFit } from "./activity.js";
import { activityChart } from "./activity-chart.js";
import { agentCounts, machineRows, partForms, partHeights, readContainers } from "./stats.js";
import { CONTAINERS_EVERY, SHOWN_MODELS, STATS_PARTS, activityView, containersView, limitsView, machinesView, modelSpanView, modelStyle, modelsOver, modelsView, partOn, todayView, tokenFigures, weekView } from "./stats-parts.js";

const PAD = 16;
const SQUARE = { regular: 12, compact: 8 };
const GAP = { regular: 3, compact: 2 };
const DAY_BARS = { regular: 80, compact: 32 };
const HEAD = 48;
const MARKS = { "claude-code": "icons/claude.svg", codex: "brand-assets/chatgpt-knot.svg", antigravity: "icons/antigravity.svg", opencode: "icons/opencode.svg" };
const TITLES = Object.fromEntries(STATS_PARTS.map(p => [p.id, p.title]));
const USES_TOKENS = new Set(["today", "models", "week"]);
/** Whether part `id` (of STATS_PARTS) is on in harns's Settings. */
const isOn = id => { const part = STATS_PARTS.find(p => p.id === id); return partOn(part, shared(part.key)); };
/** What the sidebar calls this computer. */
const localName = () => shared("machine.local-label");
/** A machine's icon: this computer's monitor, or a drive. */
const machineIcon = (t, isLocal) => svg(isLocal ? "mods/harns-stats/icons/monitor.svg" : "mods/harns-stats/icons/hard-drive.svg").size(12).flex_none().text_color(t.muted);

export default class Stats extends View {
  /**
   * Hides the right sidebar it fills when harns's Settings turn the panel off, and redraws every five seconds for the
   * agents and resets (reading the containers the first time their part is on); reads the containers again every 30 s.
   */
  init(_props, cx) {
    if (shared("harness.stats") === false) run("layout.hide", { id: "right" });
    this.containerReads = null;
    cx.timer.every(5000, cx => { if (!this.containerReads) this.readAllContainers(cx); cx.notify(); });
    cx.timer.every(CONTAINERS_EVERY, cx => this.readAllContainers(cx));
  }

  /**
   * Reads the running containers of every connected machine (readContainers) while the Containers part is on, all at
   * once; a machine that's gone keeps nothing.
   */
  readAllContainers(cx) {
    if (!isOn("containers") || this.containersBusy) return;
    this.containersBusy = true;
    const list = machines().filter(m => m.layout === "ready");
    cx.spawn(async cx => {
      try {
        const read = await Promise.all(list.map(m => readContainers(exec, m.name ?? null)));
        this.containerReads = list.map((m, i) => ({ ...read[i], name: m.name ?? null }));
      } finally { this.containersBusy = false; cx.notify(); }
    });
  }

  /**
   * Part `id` of the panel under its title: an equal share of the sidebar's height (never less than it needs), with its title in small
   * capitals (an optional note at the right, after the token icon with `tokens`) just above its body, both at the top of the share and the room left under
   * them; no rule between parts.
   */
  section(t, id, note, body, tokens = false) {
    return v_flex().w_full().flex_1().flex_shrink_0().gap(10).px(PAD).pt(12).pb(12)
      .child(h_flex().w_full().flex_none().items_center()
        .child(div().flex_1().text_size(10.5).font_semibold().text_color(t.dim).child(TITLES[id].toUpperCase()))
        .when(Boolean(note), el => el.child(h_flex().gap(4).items_center().text_size(10.5).text_color(t.dim)
          .when(tokens, el => el.child(svg("mods/harns-stats/icons/coins.svg").size(11))).child(note))))
      .child(body);
  }

  /**
   * Today (todayView): its four figures, then the days as columns, shorter in the compact form, each day's total in its
   * tooltip; under them the first day and "today". `usage` is shared `usage.tokens`, as render read it.
   */
  today(t, usage, form) {
    const view = todayView(t, this.tokens(usage), agentCounts(agents(), terminals()));
    const height = DAY_BARS[form];
    return this.section(t, "today", null, v_flex().w_full().gap(16)
      .child(h_flex().w_full().justify_between().children(view.figures.map(f => v_flex().gap(2)
        .child(div().text_size(20).text_color(f.color).child(f.value))
        .child(div().text_size(10.5).text_color(t.dim).child(f.label)))))
      .child(v_flex().w_full().gap(6)
        .child(h_flex().w_full().h(height).gap(4).items_end().children(view.bars.map(b => div().id(`day-${b.key}`).flex_1().rounded_t(2)
          .h(Math.max(2, Math.round(height * b.share))).bg(b.color).opacity(b.opacity).tooltip(b.detail))))
        .child(h_flex().w_full().justify_between().text_size(9.5).text_color(t.dim).child(div().child(view.from)).child(div().child(view.to)))));
  }

  /**
   * Limits left (limitsView): two lines per service a machine has (shared `machine.usage`, read by the status bar), one
   * in the compact form: its mark and name, then its 5-hour and 7-day windows side by side, each a small 5h or 7d, a bar
   * draining to the share left and that share, with when it resets in its tooltip.
   */
  limits(t, form) {
    const rows = limitsView(t, shared("machine.usage"));
    if (!rows.length) return null;
    const window = (id, w) => h_flex().id(`limit-${id}-${w.label}`).flex_1().min_w(0).gap(5).items_center().tooltip(w.detail)
      .child(div().flex_none().text_size(9.5).text_color(t.dim).child(w.label))
      .child(div().flex_1().min_w(0).h(5).rounded(3).bg(t.border)
        .when(w.left != null, el => el.child(div().w(`${w.left}%`).h(5).rounded(3).bg(w.color))))
      .child(div().w(28).flex_none().text_size(10.5).text_color(t.muted).child(w.text));
    const label = r => h_flex().gap(6).items_center().child(svg(MARKS[r.program]).size(12).flex_none().text_color(t.muted))
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(r.name));
    const windows = r => r.windows.map(w => window(r.id, w));
    return this.section(t, "limits", null, form === "compact"
      ? v_flex().w_full().gap(9).children(rows.map(r => h_flex().w_full().gap(10).items_center()
        .child(label(r).w(96).flex_none()).children(windows(r))))
      : v_flex().w_full().gap(12).children(rows.map(r => v_flex().w_full().gap(6)
        .child(label(r)).child(h_flex().w_full().gap(14).items_center().children(windows(r))))));
  }

  /**
   * Activity (activityView): the days the sidebar keeps (shared `usage.activity`), as many weeks as fit the panel, under the year's
   * total so far; smaller squares, so more weeks, in the compact form. The days are kept as the same object while what
   * the sidebar shares stays the same (steady), so the chart is laid out again only when they change.
   */
  activity(t, width, form) {
    const count = weeksThatFit(width, SQUARE[form], GAP[form]);
    this.kept = steady(this.kept, shared("usage.activity"));
    this.chart = activityView(this.chart, this.kept.value, count);
    return this.section(t, "activity", this.chart.note,
      activityChart(t, this.chart, { square: SQUARE[form], gap: GAP[form], total: false }), true);
  }

  /**
   * Machines (machinesView): two lines per machine, or in the compact form one with no dot (offline reads as such), its
   * shares as two-digit text at the right (gpu, where it has one, before cpu and mem, which all have) and its agents in
   * the tooltip: its icon and name, a dot in the accent while connected, and its agents, how many work and how many need
   * you; then its CPU, memory and (where it has one) busiest GPU as small bars labelled cpu, mem and gpu, as Limits draws
   * its windows, each share in the tooltip; the gpu column stays empty on a machine without one, so the bars line up down
   * the list.
   */
  machines(t, form) {
    const { note, rows } = machinesView(t, machineRows(machines(), agents(), terminals(), shared("machine.stats")), localName());
    if (!rows.length) return null;
    const meter = (key, m) => h_flex().id(`machine-${key}-${m.label}`).flex_1().min_w(0).gap(5).items_center().tooltip(m.detail)
      .child(div().flex_none().text_size(9.5).text_color(t.dim).child(m.label))
      .child(div().flex_1().min_w(0).h(5).rounded(3).bg(t.border)
        .when(m.value != null, el => el.child(div().w(`${m.width}%`).h(5).rounded(3).bg(m.color))))
      .child(div().w(28).flex_none().text_size(10.5).text_color(t.muted).child(m.text));
    const figure = m => h_flex().w(48).flex_none().justify_end().gap(3).child(div().text_color(t.dim).child(m.label)).child(div().text_color(t.muted).child(m.short));
    const name = r => div().min_w(0).truncate().text_size(11.5).text_color(r.nameColor).child(r.name);
    return this.section(t, "machines", note, v_flex().w_full().gap(12).children(rows.map(r => {
      if (form === "compact") {
        return h_flex().id(`machine-${r.key}`).w_full().gap(6).items_center().tooltip(r.detail)
          .child(machineIcon(t, r.isLocal)).child(name(r)).child(div().flex_1())
          .child(r.online
            ? h_flex().flex_none().gap(2).text_size(10.5).child(r.gpu ? figure(r.gpu) : div().w(48).flex_none()).child(figure(r.cpu)).child(figure(r.mem))
            : div().flex_none().text_size(10.5).text_color(t.dim).child(r.agents));
      }
      return v_flex().w_full().gap(6)
        .child(h_flex().w_full().gap(6).items_center()
          .child(machineIcon(t, r.isLocal)).child(name(r))
          .child(div().size(6).flex_none().rounded(3).bg(r.dotColor))
          .child(div().flex_1())
          .child(div().flex_none().text_size(10.5).text_color(r.agentsColor).child(r.agents)))
        .when(r.online, el => el.child(h_flex().w_full().gap(14).items_center()
          .child(meter(r.key, r.cpu)).child(meter(r.key, r.mem))
          .child(r.gpu ? meter(r.key, r.gpu) : div().flex_1())));
    })));
  }

  /**
   * Models (modelsView): which models the chosen span's fresh tokens went to (the button in its heading steps through 14
   * days, 30 days and the year), every machine and harness together, a line per model, as many as its share of the height
   * (`room`) holds, the rest folded into "Other", in a body that keeps that height whichever span shows, so the panel
   * doesn't move when the span changes. In the style harns's Settings pick (`harness.stats.models-style`): a column split
   * by model (2 px apart) beside a legend of each one's colour, name, share and tokens (the default), or ranked bars, each
   * model's name, a bar against the busiest and its share. `usage` is shared `usage.tokens`, as render read it.
   */
  models(t, usage, room) {
    const span = modelSpanView(shared("harness.stats.models-span"));
    const fit = Number.isFinite(room) ? Math.max(1, Math.min(SHOWN_MODELS + 1, Math.floor((room - HEAD) / 18))) : SHOWN_MODELS + 1;
    const { empty, rows } = modelsView(t, modelsOver(this.tokens(usage), span.span), fit);
    const spanButton = div().id("models-span").px(6).mr(-6).h(18).flex().items_center().rounded(5).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(span.hint)
      .on_click((_e, cx) => { setShared("harness.stats.models-span", span.next); cx.notify(); }).child(span.label);
    if (empty) return this.section(t, "models", spanButton, div().text_size(11).text_color(t.dim).child(empty));
    const footprint = fit * 18 - 4;
    if (modelStyle(shared("harness.stats.models-style")) === "bars") {
      return this.section(t, "models", spanButton, v_flex().w_full().h(footprint).gap(4).children(rows.map(m => h_flex().id(`model-${m.key}`).w_full().h(14).gap(8).items_center().tooltip(m.detail)
        .child(div().w(116).flex_none().truncate().text_size(11).text_color(t.muted).child(m.name))
        .child(div().flex_1().min_w(0).h(6).child(div().h(6).rounded(3).bg(m.color).w(`${m.width}%`)))
        .child(div().w(30).flex_none().text_size(10.5).text_color(t.muted).child(m.share)))));
    }
    const height = rows.length * 18 - 4, parts = partHeights(rows.map(m => m.fresh), height, 2, 2);
    return this.section(t, "models", spanButton, h_flex().w_full().h(footprint).gap(14).items_start()
      .child(v_flex().w(12).h(height).flex_none().gap(2).children(rows.map((m, i) => div().id(`model-part-${m.key}`).w_full().flex_none().rounded(2).bg(m.color)
        .h(parts[i]).tooltip(m.detail))))
      .child(v_flex().flex_1().min_w(0).gap(4).children(rows.map(m => h_flex().w_full().h(14).gap(8).items_center()
        .child(div().size(8).flex_none().rounded(2).bg(m.color))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(m.name))
        .child(div().w(34).flex_none().text_right().text_size(10.5).text_color(t.muted).child(m.share))
        .child(div().w(44).flex_none().text_right().text_size(10.5).text_color(t.dim).child(m.tokens))))));
  }

  /**
   * Containers (containersView): the running containers of each machine that has Docker, grouped under its name, each a
   * dot, its name and how long it's been up, its image in the tooltip; compact, one line per machine with how many run
   * and how many are unhealthy. A machine whose Docker can't be read says so, the reason in the tooltip.
   */
  containers(t, form) {
    const { note, message, machines: hosts } = containersView(t, this.containerReads, localName());
    if (message) return this.section(t, "containers", null, div().text_size(11).text_color(t.dim).child(message));
    const head = m => h_flex().id(`containers-${m.key}`).w_full().gap(6).items_center().when(Boolean(m.detail), el => el.tooltip(m.detail))
      .child(machineIcon(t, m.isLocal)).child(div().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(m.name)).child(div().flex_1())
      .child(div().flex_none().text_size(10.5).text_color(m.summaryColor).child(m.summary));
    const row = (m, c) => h_flex().id(`container-${m.key}-${c.key}`).w_full().pl(18).gap(8).items_center().tooltip(c.detail)
      .child(div().size(6).flex_none().rounded(3).bg(c.color))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(c.name))
      .child(div().flex_none().text_size(10).text_color(t.dim).child(c.up));
    return this.section(t, "containers", note, form === "compact"
      ? v_flex().w_full().gap(8).children(hosts.map(head))
      : v_flex().w_full().gap(10).children(hosts.map(m => v_flex().w_full().gap(5).child(head(m)).children(m.rows.map(c => row(m, c))))));
  }

  /**
   * This week by harness (weekView): each harness's tokens over seven days as a bar against the busiest, the busiest
   * first. `usage` is shared `usage.tokens`, as render read it.
   */
  week(t, usage) {
    const rows = weekView(t, this.tokens(usage).week);
    if (!rows.length) return null;
    return this.section(t, "week", null, v_flex().w_full().gap(7).children(rows.map(h => h_flex().w_full().gap(8).items_center()
      .child(div().w(80).flex_none().text_size(11).text_color(t.muted).child(h.name))
      .child(div().flex_1().min_w(0).h(6).child(div().w(`${h.width}%`).h(6).rounded(3).bg(h.color)))
      .child(div().w(44).flex_none().text_size(10.5).text_color(t.foreground).child(h.tokens)))));
  }

  /**
   * The figures of `usage` (shared `usage.tokens`, which render reads once: herdr copies all of its year of quarter
   * hours on each read), worked out once a reading and a day (tokenFigures).
   */
  tokens(usage) {
    return (this.figures = tokenFigures(this.figures, usage?.hours ?? null, usage?.at ?? null));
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
    const shown = (this.containerReads ?? []).filter(m => !m.missing);
    const lines = shown.reduce((n, m) => n + 1 + (m.list?.length ?? 0), 0);
    return { id: "containers", regular: HEAD + Math.max(1, lines) * 18 + Math.max(0, shown.length - 1) * 10, compact: HEAD + Math.max(1, shown.length) * 16 + Math.max(0, shown.length - 1) * 8 };
  }

  /**
   * The right sidebar's body, under its header (harns-tabs): the parts harns's Settings turn on (all but the week by
   * harness unless chosen), each regular or compact as its equal share of the measured height holds it (partForms),
   * scrolling past that; with none on, where to turn them on. Shared `usage.tokens` is read once, and only when a part
   * that draws from it is on: herdr copies the whole value on each read, which alone takes a good part of a render.
   */
  render() {
    const t = theme();
    const root = layout();
    const designWidth = (find(root, "right")?.size?.px ?? 340) - (find(root, "right-divider")?.size?.px ?? 0);
    const width = designWidth - 2 * PAD;
    const services = limitsView(t, shared("machine.usage")).length;
    const hosts = machines().length;
    const stack = (n, regularRow, compactRow, regularGap, compactGap) => ({
      regular: HEAD + n * regularRow + Math.max(0, n - 1) * regularGap, compact: HEAD + n * compactRow + Math.max(0, n - 1) * compactGap,
    });
    const chosen = [
      isOn("today") && { id: "today", regular: HEAD + 80 + DAY_BARS.regular, compact: HEAD + 80 + DAY_BARS.compact },
      isOn("limits") && services && { id: "limits", ...stack(services, 36, 16, 12, 9) },
      isOn("activity") && { id: "activity", regular: HEAD + 7 * SQUARE.regular + 6 * GAP.regular, compact: HEAD + 7 * SQUARE.compact + 6 * GAP.compact },
      isOn("models") && this.modelHeights(),
      isOn("machines") && hosts && { id: "machines", ...stack(hosts, 36, 16, 12, 8) },
      isOn("containers") && this.containerHeights(),
      isOn("week") && { id: "week", regular: HEAD + 120, compact: HEAD + 120 },
    ].filter(Boolean);
    const forms = partForms(chosen, this.height ?? Infinity);
    const usage = chosen.some(p => USES_TOKENS.has(p.id)) ? shared("usage.tokens") : null;
    const draw = { today: f => this.today(t, usage, f), limits: f => this.limits(t, f), activity: f => this.activity(t, width, f), machines: f => this.machines(t, f), containers: f => this.containers(t, f), models: () => this.models(t, usage, (this.height ?? Infinity) / chosen.length), week: () => this.week(t, usage) };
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
