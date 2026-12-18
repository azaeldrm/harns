import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { themes, shared, setShared, window, props, closeOverlay, layout, run, settings } from "herdr";
import { theme } from "./desktop-theme.js";
import { find } from "./layout.js";
import { SCENE_NAMES } from "./backdrop-scenes.js";
import { SCENE_PREVIEWS } from "./scene-previews.js";
import { usagePlace } from "./token-usage.js";
import { quotaShown } from "./quota-bars.js";
import { COLORS_KEY, COLOR_THEMES, OMARCHY_THEME, applyColorTheme, colorChoice } from "./harns-colors.js";
import { rangeColor, rangeCalm } from "./tones.js";
import { CHAT_FONT_KEY, chatFont, chatFonts } from "./chat-font.js";
import { FOLDED_RIGHT } from "./responsive-sidebars.js";

const SECTIONS = [
  { id: "general", title: "General", icon: "mods/harns-settings/icons/laptop.svg" },
  { id: "sidebar", title: "Sidebar", icon: "mods/harns-settings/icons/sidebar.svg" },
  { id: "chat", title: "Chat", icon: "mods/harns-settings/icons/message.svg" },
  { id: "status", title: "Status bar", icon: "mods/harns-settings/icons/panel-bottom.svg" },
  { id: "stats", title: "Stats panel", icon: "mods/harns-settings/icons/gauge.svg" },
  { id: "simulator", title: "Simulator", icon: "mods/harns-settings/icons/smartphone.svg" },
];

const COLORS = [
  { id: "harns", name: "harns", about: "The logo's colours: teal for what you pick and where you are, warming through yellow to orange as bars fill and agents need you." },
  { id: "mono", name: "Monochrome", about: "Grays throughout, agents at work near white. Only signals keep colour: red for a question or a bar near full, green for done." },
  { id: "lively", name: "Lively", about: "Each agent in its own colours, amber for what you pick, and green through orange to red as bars fill and agents need you." },
];
const OMARCHY_COLORS = { id: OMARCHY_THEME, name: "Omarchy", about: "Follows the active Omarchy theme as it changes." };

/** The colours each choice's preview draws: its theme's accent, selected and working, as in `themes/`. */
const COLOR_SWATCHES = {
  harns: { accent: "#5ccfcb", selected: "#10292a", working: "#f8c55e" },
  mono: { accent: "#c4c8ca", selected: "#24282b", working: "#eceeef" },
  lively: { accent: "#e9aa35", selected: "#2a2113", working: "#e9aa35" },
};

const STYLES = [
  { id: "classic", name: "Classic", about: "Each machine boxed with its agents and stats." },
  { id: "tree", name: "Tree", about: "Agents hang from their machine on lines." },
];

const PREVIEW_W = 154, PREVIEW_H = 90;
const BACKGROUNDS = SCENE_NAMES.map(s => ({ id: s.id, name: s.label, about: `${s.about} Dimmer behind a conversation.` }));

const CONTEXT_BARS = [
  { id: "fill", name: "Fill", about: "Fills up as a session uses its context window, its colour moving along the theme's range from calm to urgent." },
  { id: "health", name: "Health bar", about: "Drains as a session uses its context window, its colour moving along the theme's range as it empties. The chat's context meter drains with it and says how much is left." },
];

const MODEL_STYLES = [
  { id: "column", name: "Column", about: "One tall column split by model, and beside it each model's share and tokens." },
  { id: "bars", name: "Ranked bars", about: "A line per model: its name, a bar against the busiest, and its share." },
];
const modelStyle = value => (value === "bars" ? "bars" : "column");
const USAGE = [
  { id: "strip", name: "Strip", about: "Under the agents: today's tokens over two weeks of columns. Rest on it for each day by harness." },
  { id: "footer", name: "Footer", about: "Beside the settings icons: a week of small columns and today's tokens. Rest on it for each day by harness." },
];

const VIEWS = [
  { id: "chat", name: "Chat", about: "A new agent session starts as a chat, with the Chat and Terminal switch in its header. Each session keeps the view you last left it in." },
  { id: "terminal", name: "Terminal", about: "A new agent session starts on its terminal. Each session keeps the view you last left it in." },
];

export default class HarnessSettings extends View {
  init(_props, cx) {
    this.section = SECTIONS.some(s => s.id === props()?.section) ? props().section : "general";
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.name = InputState.new({ placeholder: shared("harness.local-hostname") ?? "This computer" });
    this.name.set_value(String(shared("harness.local-name") ?? ""));
    this.name.on("change", () => {
      const value = this.name.value();
      setShared("harness.local-name", value);
      setShared("machine.local-label", value.trim() || shared("harness.local-hostname") || "This computer");
    });
    const font = chatFont(shared(CHAT_FONT_KEY));
    this.font = InputState.new({ placeholder: "Any installed font, by name" });
    this.font.set_value(font && !chatFonts(window()?.platform).some(f => f.id === font) ? font : "");
    this.font.on("change", (_e, cx) => { setShared(CHAT_FONT_KEY, chatFont(this.font.value())); cx.notify(); });
    this.font.on("focus", (_e, cx) => { this.fontTyping = true; cx.notify(); });
    this.font.on("blur", (_e, cx) => { this.fontTyping = false; cx.notify(); });
    this.name.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.name.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
  }

  /** A group's title, as Herdr's settings write them. */
  heading(t, text) {
    return div().pt(6).pb(8).text_size(12).font_semibold().text_color(t.dim).child(text.toUpperCase());
  }

  /** One setting: what it is on the left, the control on the right. */
  row(t, title, about, control) {
    return h_flex().w_full().gap(16).py(12).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(14).text_color(t.foreground).child(title))
        .when(Boolean(about), el => el.child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(about))))
      .child(div().flex_none().child(control));
  }

  /** An on/off switch, as Herdr's settings draw it. */
  toggle(t, id, on, onClick) {
    return div().id(id).w(36).h(20).rounded(10).p(2).cursor_pointer().bg(on ? t.accent : t.hover).flex()
      .when(on, el => el.justify_end()).on_click(onClick)
      .child(div().w(16).h(16).rounded(8).bg(on ? t.accent_foreground ?? t.background : t.muted));
  }

  /** A row switching a shared value that's on unless set to false, or with `optIn` off unless set to true. */
  flag(t, key, title, about, onChange, optIn = false) {
    const on = optIn ? shared(key) === true : shared(key) !== false;
    return this.row(t, title, about, this.toggle(t, `flag-${key}`, on, () => { setShared(key, !on); onChange?.(!on); }));
  }

  /**
   * General: the colours harns wears (a theme each), whether the tab bar shows the tabs, then this computer's name in
   * the sidebar and the status bar.
   */
  general(t) {
    const omarchy = themes().find(palette => palette.name === OMARCHY_THEME);
    const options = omarchy ? [...COLORS, OMARCHY_COLORS] : COLORS;
    const saved = colorChoice(shared(COLORS_KEY), Boolean(omarchy));
    const chosen = omarchy && settings().theme === OMARCHY_THEME ? OMARCHY_THEME
      : !omarchy && saved === OMARCHY_THEME ? "mono" : saved;
    return v_flex().w_full()
      .child(this.heading(t, "Colours"))
      .child(this.cards(t, options, chosen, id => id === OMARCHY_THEME
        ? this.omarchyPreview(omarchy.colors) : this.colorPreview(t, id), id => {
        setShared(COLORS_KEY, id);
        applyColorTheme(run, layout(), COLOR_THEMES[id]);
      }))
      .child(div().h(18))
      .child(this.heading(t, "Tab bar"))
      .child(this.flag(t, "harness.tabs", "Show tabs", "The open sessions as tabs above the work area. Off: the bar goes; the sidebar switches sessions, and the right sidebar's header holds the buttons.", undefined, true))
      .child(div().h(18))
      .child(this.heading(t, "This computer"))
      .child(this.row(t, "Name", "How this computer is called in the sidebar and the status bar. Empty: its hostname.",
        div().id("local-name").w(200).h(30).px(10).flex().items_center().rounded(7).border_1()
          .border_color(this.typing ? t.accent : t.border).bg(t.background).cursor_text()
          .child(Input.new(this.name).h_full().text_size(13).text_color(t.foreground))));
  }

  /** Shows swatches from Herdr's current Omarchy palette in the Omarchy card. */
  omarchyPreview(c) {
    return h_flex().gap(5).p(8).rounded(5).bg(c.background)
      .children([c.accent, c.foreground, c.selection ?? c.selected].map(color => div().flex_1().h(32).rounded(4).bg(color)));
  }

  /**
   * One option as Herdr's settings show layouts: a picture of it, its name under it with a check when it's the one in
   * use, the chosen card outlined in the accent. With `bleed` the picture fills its box to the edges. `disabled` greys it
   * and takes away its click, for a choice that does nothing while the chat is off.
   */
  card(t, id, name, chosen, preview, onClick, bleed = false, disabled = false) {
    return v_flex().id(id).w(168).p(6).gap(8).rounded(10).border_1().border_color(chosen ? t.accent : "#00000000")
      .when(disabled, el => el.opacity(0.45))
      .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.raised)).on_click(onClick))
      .child(div().relative().w_full().h(92).flex().flex_col().justify_center().rounded(7).bg(bleed ? t.background : t.surface ?? t.background).border_1().border_color(t.border).overflow_hidden()
        .when(!bleed, el => el.p(10))
        .child(preview))
      .child(h_flex().px(2).gap(6).items_center()
        .child(div().text_size(13.5).text_color(chosen ? t.foreground : t.muted).child(name))
        .when(chosen, el => el.child(svg("mods/harns-settings/icons/check.svg").size(13).text_color(t.accent))));
  }

  /**
   * A choice between options, drawn as cards, and what the chosen one does under them; `disabled` greys both, keeping
   * them in place so nothing moves.
   */
  cards(t, options, chosen, preview, choose, bleed = false, disabled = false) {
    const now = options.find(o => o.id === chosen);
    return v_flex().w_full().gap(10).pb(18).border_b(1).border_color(t.border)
      .child(h_flex().gap(10).flex_wrap()
        .children(options.map(o => this.card(t, `card-${o.id}`, o.name, o.id === chosen, preview(o.id), () => choose(o.id), bleed, disabled))))
      .when(Boolean(now?.about), el => el.child(div().px(2).text_size(12.5).line_height("18px").text_color(t.dim).when(disabled, el => el.opacity(0.5)).child(now.about)));
  }

  /**
   * A sidebar and tab bar drawn small in a choice's colours: the selected agent on its tint with an accent edge, an
   * agent at work with its dot, the shown tab underlined, and its range from empty to full.
   */
  colorPreview(t, id) {
    const c = COLOR_SWATCHES[id];
    const line = (w, color) => div().h(3).w(w).flex_none().rounded_full().bg(color);
    const row = (w, dot, extra) => h_flex().h(14).px(5).gap(5).items_center().rounded(3).child(div().size(5).flex_none().rounded_full().bg(dot)).child(line(w, t.dim)).when(Boolean(extra), extra);
    return v_flex().gap(6)
      .child(h_flex().gap(8).items_end().child(v_flex().gap(3).child(line(28, t.muted)).child(div().h(2).w(28).bg(c.accent))).child(line(22, t.dim)))
      .child(row(58, t.muted, el => el.bg(c.selected).border_l(2).border_color(c.accent)))
      .child(row(46, c.working))
      .child(h_flex().mt(2).gap(1).children(Array.from({ length: 12 }, (_, i) => div().h(5).flex_1().bg(rangeColor({ accent: c.accent }, i / 11 * rangeCalm({ accent: c.accent }))))));
  }

  /** A machine with three agents, drawn small in a style: Classic boxed with its rings, Tree hanging from lines. */
  stylePreview(t, id) {
    const line = (w, c) => div().h(3).w(w).flex_none().rounded_full().bg(c);
    const dot = c => div().size(5).flex_none().rounded(1.5).bg(c);
    const agent = w => h_flex().gap(5).items_center().child(dot(t.muted)).child(line(w, t.dim));
    const header = h_flex().gap(5).items_center().child(dot(t.foreground)).child(line(34, t.muted));
    if (id === "classic") return v_flex().w_full().rounded(5).border_1().border_color(t.border).overflow_hidden()
      .child(v_flex().gap(5).px(6).py(5).bg(t.raised)
        .child(header)
        .child(h_flex().gap(4).children([0, 1, 2].map(() => div().size(5).rounded_full().border_1().border_color(t.accent)))))
      .child(v_flex().gap(6).px(6).py(6).children([62, 48, 56].map(agent)));
    return v_flex().gap(6)
      .child(header)
      .child(v_flex().relative().pl(10).gap(7)
        .child(div().absolute().left(2).top(-3).bottom(3).w(1).bg(t.dim))
        .children([62, 48, 56].map(w => h_flex().relative().child(div().absolute().left(-8).top(1).w(6).h(1).bg(t.dim)).child(agent(w)))));
  }

  /** Three sessions' context bars as a style draws them: early, halfway, nearly full. */
  barPreview(t, id) {
    const bars = id === "health"
      ? [[80, rangeColor(t, 0.2)], [40, rangeColor(t, 0.6)], [18, rangeColor(t, 0.82)]]
      : [[30, rangeColor(t, 0.3)], [80, rangeColor(t, 0.8)], [94, rangeColor(t, 0.94)]];
    return v_flex().gap(11)
      .children(bars.map(([share, color]) => h_flex().gap(7).items_center()
        .child(div().size(5).flex_none().rounded(1.5).bg(t.muted))
        .child(div().w(96).h(4).rounded_full().bg(t.border)
          .child(div().h_full().rounded_full().w(Math.round(96 * share / 100)).bg(color)))));
  }

  /** The bottom of the sidebar drawn small, with usage where an option puts it: a strip of columns, or in the footer. */
  /** The Models part drawn small in a style: a split column beside its legend, or ranked bars. */
  modelPreview(t, id) {
    const parts = [[0.5, t.accent], [0.25, t.muted], [0.15, t.dim], [0.1, t.border]];
    const line = w => div().h(3).w(w).flex_none().rounded_full().bg(t.dim);
    if (id === "bars") return v_flex().w_full().gap(6).children(parts.map(([share, color], i) => h_flex().gap(6).items_center()
      .child(line(30 - i * 3)).child(div().h(5).w(Math.round(90 * share / 0.5)).rounded(2).bg(color))));
    return h_flex().w_full().gap(10).items_start()
      .child(v_flex().w(7).h(46).flex_none().gap(1).children(parts.map(([share, color]) => div().w_full().rounded(1).bg(color).h(`${share * 100}%`))))
      .child(v_flex().gap(6).children(parts.map(([, color], i) => h_flex().gap(5).items_center().child(div().size(5).rounded(1).bg(color)).child(line(46 - i * 6)))));
  }

  usagePreview(t, id) {
    const heights = [3, 5, 2, 8, 6, 2, 10, 7, 3, 12, 9, 4, 11, 6];
    const cols = (list, w) => h_flex().gap(2).items_end().h(14)
      .children(list.map((h, i) => div().w(w).flex_none().h(h).rounded(1).bg(i === list.length - 1 ? t.accent : t.muted).opacity(i === list.length - 1 ? 1 : 0.5)));
    const footer = h_flex().gap(5).items_center()
      .children([0, 1, 2].map(() => div().size(7).rounded(2).bg(t.dim)))
      .when(id === "footer", el => el.child(div().flex_1()).child(cols(heights.slice(-7), 3)));
    return v_flex().w_full().gap(8)
      .child(v_flex().gap(5).opacity(0.5).child(div().h(3).w(90).rounded_full().bg(t.dim)).child(div().h(3).w(70).rounded_full().bg(t.dim)))
      .child(id === "strip" ? cols(heights, 6) : div().h(14))
      .child(footer);
  }

  /**
   * A frame of the scene itself (scene-previews.js), its 13 px cells shrunk to fill the card's picture, in the chat's
   * mono font; its colours are tints that sit on the theme's background.
   */
  backgroundPreview(t, id) {
    const p = SCENE_PREVIEWS[id];
    if (!p) return div();
    const cw = PREVIEW_W / p.cols, ch = PREVIEW_H / p.rows;
    const runs = [];
    p.runs.forEach((row, r) => row.forEach(([col, text, fg, bg]) => {
      let el = div().absolute().left(col * cw).top(r * ch).w(text.length * cw).h(ch).overflow_hidden().whitespace_nowrap().child(text);
      if (fg) el = el.text_color(fg);
      if (bg) el = el.bg(bg);
      runs.push(el);
    }));
    return div().absolute().inset_0().overflow_hidden()
      .font_family("JetBrains Mono").text_size(cw / 0.6).line_height(`${ch}px`)
      .children(runs);
  }

  /** A new agent session's view drawn small: its message bubbles, or its terminal's prompt and output. */
  viewPreview(t, id) {
    const line = (w, c, opacity = 1) => div().h(4).w(w).flex_none().rounded_full().bg(c).opacity(opacity);
    const title = h_flex().items_center().gap(4)
      .child(div().size(5).flex_none().rounded(1.5).bg(t.muted))
      .child(line(34, t.dim, 0.6));
    if (id === "terminal") return v_flex().w_full().gap(7)
      .child(title)
      .child(v_flex().gap(5).rounded(5).border_1().border_color(t.border).bg(t.background).px(6).py(6)
        .child(h_flex().items_center().gap(4).child(div().w(3).h(3).flex_none().bg(t.accent)).child(line(48, t.muted, 0.7)))
        .child(line(92, t.dim, 0.5))
        .child(line(66, t.dim, 0.5))
        .child(h_flex().items_center().gap(4).child(div().w(3).h(3).flex_none().bg(t.accent)).child(line(28, t.muted, 0.7))));
    return v_flex().w_full().gap(6)
      .child(title)
      .child(h_flex().justify_end().child(div().h(10).w(62).rounded(5).bg(t.raised)))
      .child(h_flex().justify_start().child(div().h(10).w(92).rounded(5).bg(t.surface).border_1().border_color(t.border)))
      .child(h_flex().justify_start().child(div().h(10).w(58).rounded(5).bg(t.surface).border_1().border_color(t.border)))
      .child(div().h(10).w_full().rounded(5).bg(t.surface).border_1().border_color(t.border));
  }

  /**
   * The sidebar's look (one of the styles), how its agents' context bars read, and where it shows token usage, each a
   * row of picture cards (token usage after its own switch, its cards greyed while it's off); then whether it shows the
   * activity chart.
   */
  sidebar(t) {
    const style = ["classic", "contained"].includes(shared("harness.sidebar")) ? "classic" : "tree";
    const bar = shared("harness.context-bar") === "health" ? "health" : "fill";
    return v_flex().w_full()
      .child(this.heading(t, "Style"))
      .child(this.cards(t, STYLES, style, id => this.stylePreview(t, id), id => setShared("harness.sidebar", id)))
      .child(div().h(18))
      .child(this.heading(t, "Context bar"))
      .child(this.cards(t, CONTEXT_BARS, bar, id => this.barPreview(t, id), id => setShared("harness.context-bar", id)))
      .child(div().h(18))
      .child(this.heading(t, "Token usage"))
      .child(this.flag(t, "harness.token-usage", "Show token usage", "Every harness's tokens by day, where the cards below put it, and on the folded sidebar.", undefined, true))
      .child(this.cards(t, USAGE, usagePlace(shared("harness.usage")), id => this.usagePreview(t, id), id => setShared("harness.usage", id), false, shared("harness.token-usage") !== true))
      .child(this.flag(t, "harness.activity", "Activity chart", "Tokens per day, as many weeks as the sidebar fits, above the usage and the footer. Rest on a square for its day.", undefined, true));
  }

  /**
   * agent-chat's settings (its keys keep their herdr-chat. names): agents as a chat, where a new session starts
   * (`herdr-chat.default-view`), and the background behind the chat: on when `herdr-chat.animation` is true, playing
   * one of its scenes (`herdr-chat.backdrop`). Picking a scene while it's off turns it on.
   */
  chat(t) {
    const scene = SCENE_NAMES.some(s => s.id === shared("herdr-chat.backdrop")) ? shared("herdr-chat.backdrop") : SCENE_NAMES[0].id;
    const chat = shared("herdr-chat.chat") !== false;
    const view = shared("herdr-chat.default-view") === "terminal" ? "terminal" : "chat";
    const font = chatFont(shared(CHAT_FONT_KEY));
    const fonts = chatFonts(window()?.platform);
    return v_flex().w_full()
      .child(this.heading(t, "Chat"))
      .child(this.flag(t, "herdr-chat.chat", "Open agents as a chat", "Off: agents' tabs show their terminal, without the Chat and Terminal switch.",
        on => { if (!on && find(layout(), "chat-view")) run("layout.select", { stack: "chat-view", child: "terminal-panel" }); }))
      .child(div().h(18))
      .child(this.heading(t, "Font"))
      .child(this.cards(t, fonts, fonts.some(f => f.id === (font ?? "default")) ? font ?? "default" : null, id => this.fontPreview(t, id), id => {
        setShared(CHAT_FONT_KEY, id === "default" ? null : id);
        this.font.set_value("");
      }))
      .child(this.row(t, "Other font", "Any font installed on this computer, by its name. It applies as you type; empty goes back to the cards.",
        div().id("chat-font").w(220).h(30).px(10).flex().items_center().rounded(7).border_1()
          .border_color(this.fontTyping ? t.accent : t.border).bg(t.background).cursor_text()
          .child(Input.new(this.font).h_full().text_size(13).text_color(t.foreground))))
      .child(div().h(18))
      .child(this.heading(t, "New sessions"))
      .when(!chat, el => el.child(div().px(2).pb(10).text_size(12.5).line_height("18px").text_color(t.dim)
        .child("No effect while Open agents as a chat is off: every agent tab opens on its terminal.")))
      .child(this.cards(t, VIEWS, view, id => this.viewPreview(t, id), id => setShared("herdr-chat.default-view", id), false, !chat))
      .child(div().h(18))
      .child(this.heading(t, "Background"))
      .child(this.flag(t, "herdr-chat.animation", "Animated background", "A dimmed scene behind the chat and Home.", undefined, true))
      .child(div().h(12))
      .child(this.cards(t, BACKGROUNDS, scene, id => this.backgroundPreview(t, id), id => {
        setShared("herdr-chat.animation", true);
        setShared("herdr-chat.backdrop", id);
      }, true));
  }

  /** A few lines of a conversation in font `id` (herdr's own for "default"), as the chat would show them. */
  fontPreview(t, id) {
    return v_flex().gap(5).when(id !== "default", el => el.font_family(id))
      .child(div().text_size(13).text_color(t.foreground).child("Readable at a glance."))
      .child(div().text_size(11.5).line_height("16px").text_color(t.muted).child("3 files changed, 12 tests passed."));
  }

  /** The status bar at the bottom, and what it shows. */
  status(t) {
    return v_flex().w_full()
      .child(this.heading(t, "Status bar"))
      .child(this.flag(t, "harness.status", "Show the status bar", "The bar under the work area.",
        on => run(on ? "layout.show" : "layout.hide", { id: "status" })))
      .child(this.row(t, "Quota bars", "Claude Code's, Codex's and (where a machine has agy) Antigravity's 5-hour windows, and 7 days while hovered.",
        this.toggle(t, "flag-harness.quota", quotaShown(shared), () => setShared("harness.quota", !quotaShown(shared)))))
      .child(this.flag(t, "harness.commands-hint", "Commands hint", "The shortcut that opens the command palette, at the right end.", undefined, true));
  }

  /** The stats panel at the right: whether it shows, and which of its parts; the week by harness only when chosen. */
  stats(t) {
    return v_flex().w_full()
      .child(this.heading(t, "Stats panel"))
      .child(this.flag(t, "harness.stats", "Show the stats panel", "What the right sidebar shows unless Files, Changes or the Simulator is open there. Off: the sidebar opens only for those.",
        on => {
          if (shared(FOLDED_RIGHT) === true) setShared(FOLDED_RIGHT, null);
          if (on) run("layout.select", { stack: "right-body", child: "stats" });
          run(on ? "layout.show" : "layout.hide", { id: "right" });
        }))
      .child(div().h(18))
      .child(this.heading(t, "Parts"))
      .child(this.flag(t, "harness.stats.today", "Today", "Tokens so far, how many agents work and need you, and the last 14 days as columns with their average."))
      .child(this.flag(t, "harness.stats.limits", "Limits", "Each service's 5-hour and 7-day tokens left; when it resets is in the tooltip."))
      .child(this.flag(t, "harness.stats.activity", "Activity", "Tokens per day as squares over the weeks that fit, with the year's total."))
      .child(this.flag(t, "harness.stats.models", "Models", "Which models the last 14 days' tokens went to, local ones included, every harness and machine together."))
      .child(this.cards(t, MODEL_STYLES, modelStyle(shared("harness.stats.models-style")), id => this.modelPreview(t, id),
        id => setShared("harness.stats.models-style", id), false, shared("harness.stats.models") === false))
      .child(this.flag(t, "harness.stats.machines", "Machines", "Each machine's agents, and its CPU, memory and GPU while it's connected."))
      .child(this.flag(t, "harness.stats.containers", "Containers", "Each machine's running Docker containers, read every 30 s while this is on.", undefined, true))
      .child(this.flag(t, "harness.stats.week", "This week by harness", "Each harness's tokens over the last seven days.", undefined, true));
  }

  /** Whether the tab bar offers the Simulator panel. */
  simulator(t) {
    const supported = ["windows", "linux"].includes(window()?.platform);
    const on = shared("harness.simulator") !== false;
    return v_flex().w_full()
      .child(this.heading(t, "Simulator"))
      .child(this.row(t, "Show the Simulator", supported ? "A device for each session, in a panel beside the chat." : "Needs Windows or Linux.",
        supported ? this.toggle(t, "simulator-on", on, () => setShared("harness.simulator", !on)) : div()));
  }

  render() {
    const t = theme();
    const nav = v_flex().flex_none().w(190).h_full().p(10).gap(2).border_r(1).border_color(t.border)
      .child(div().px(10).pt(6).pb(12).text_size(16).font_semibold().text_color(t.foreground).child("harns"))
      .children(SECTIONS.map(s => {
        const on = s.id === this.section;
        return h_flex().id(`hs-${s.id}`).gap(10).px(10).py(7).items_center().rounded(7).cursor_pointer()
          .bg(on ? t.raised : "#00000000").hover(st => st.bg(t.raised))
          .on_click((_e, cx) => { this.section = s.id; cx.notify(); })
          .child(svg(s.icon).size(15).text_color(on ? t.accent : t.dim))
          .child(div().flex_1().text_size(13.5).text_color(on ? t.foreground : t.muted).child(s.title));
      }));
    const page = { general: () => this.general(t), sidebar: () => this.sidebar(t), chat: () => this.chat(t), status: () => this.status(t), stats: () => this.stats(t), simulator: () => this.simulator(t) }[this.section];
    return h_flex().id("harns-settings").track_focus(this.handle).w_full().h(480).items_start()
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); closeOverlay(props()?.overlay); } })
      .child(nav)
      .child(div().id("hs-body").flex_1().min_w(0).h_full().overflow_y_scroll()
        .child(div().px(28).py(22).child(page())));
  }
}
