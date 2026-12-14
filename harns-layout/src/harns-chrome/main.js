import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Popup, Popover } from "gpui-base";
import { themes, run, props, window, shared, setShared, updates, layout, agents, openOverlay, settings } from "herdr";
import { theme } from "./desktop-theme.js";
import { find, narrow } from "./layout.js";
import { showHome } from "./open-home.js";
import { COLORS_KEY, OMARCHY_THEME, applyColorTheme, themeToApply } from "./harns-colors.js";
import { orb } from "./orbs.js";
import { usageDays, usagePlace } from "./token-usage.js";
import { usageDetails, usageSpark } from "./usage-card.js";
import { readThemeArt } from "./theme-art.js";
import { logo, orbLogo } from "./logo.js";
import { FOLDED_LEFT, SIDEBAR_WIDTH, draggedWidth, fitSidebars, workspaceWidth } from "./responsive-sidebars.js";

const agentsWorking = () => agents().some(a => a.status === "working");

const railWidth = () => window()?.platform === "macos" ? 76 : 52;
const SIDEBAR_DEFAULT_KEY = "harns.sidebar.default-width";

/** Replaces the previous left default in existing layouts and in the saved widths of folded sidebars. */
function updateSidebarDefault(root) {
  const sidebar = find(root, "sidebar");
  if (!sidebar || shared(SIDEBAR_DEFAULT_KEY) === SIDEBAR_WIDTH) return;
  const oldWidth = 268;
  for (const key of ["sidebar.width", FOLDED_LEFT]) {
    if (shared(key) === oldWidth) setShared(key, SIDEBAR_WIDTH);
  }
  if (sidebar.size?.px === oldWidth) run("layout.resize", { id: "sidebar", px: SIDEBAR_WIDTH });
  setShared(SIDEBAR_DEFAULT_KEY, SIDEBAR_WIDTH);
}

/** To the rail (on macOS wide enough for the traffic lights), or back to the width it had. */
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  const collapsed = narrow();
  const prior = shared(FOLDED_LEFT);
  if (prior != null) setShared(FOLDED_LEFT, null);
  if (!collapsed) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !collapsed);
  run("layout.resize", { id: "sidebar", px: collapsed ? (prior ?? shared("sidebar.width") ?? SIDEBAR_WIDTH) : railWidth() });
}

export default class WorkspaceChrome extends View {
  /**
   * Puts the chosen colours back on at start: an install writes the layout with the Monochrome theme, so the brand bar
   * switches to the colour theme when that's the choice in harns's settings. The brand also watches the window width
   * while the tab bar or chat is hidden.
   */
  init(_props, cx) {
    if (props()?.footer || props()?.divider) return;
    readThemeArt(cx);
    updateSidebarDefault(layout());
    const choice = shared(COLORS_KEY);
    const omarchyAvailable = choice === OMARCHY_THEME && themes().some(t => t.name === OMARCHY_THEME);
    const root = layout();
    const name = themeToApply(choice, root?.theme, omarchyAvailable);
    if (name) applyColorTheme(run, root, name);
    cx.timer.every(200, () => {
      const root = layout();
      const width = workspaceWidth(settings);
      fitSidebars({ width, previousWidth: this.windowWidth, sidebar: find(root, "sidebar"), right: find(root, "right"),
        rail: railWidth(), shared, setShared, run });
      this.windowWidth = width;
    });
  }

  /** Resets the pressed sidebar and clears any automatically kept left width. */
  resetDivider(id) {
    if (id === "sidebar") {
      if (shared(FOLDED_LEFT) != null) setShared(FOLDED_LEFT, null);
      setShared("sidebar.width", SIDEBAR_WIDTH);
      setShared("sidebar.collapsed", false);
    }
    run("layout.resize", { id, px: SIDEBAR_WIDTH });
  }

  /** Draws the full-height resize handle and follows its drag across the window. */
  divider(t, id) {
    return div().id(`resize-${id}`).size_full().bg(t.surface).cursor_col_resize()
      .hover(el => el.bg(t.border))
      .on_mouse_down("left", (event, cx) => {
        cx.stop_propagation();
        this.drag = null;
        if (event.click_count === 2) { this.resetDivider(id); return; }
        const sidebar = find(layout(), id);
        const width = sidebar?.size?.px;
        if (width != null) this.drag = { sidebar, width, x: event.position.x, zoom: Number(settings()?.zoom) || 1, last: width };
      })
      .on_window_mouse_move(event => {
        if (event.pressed_button !== "left") { this.drag = null; return; }
        if (!this.drag) return;
        const { sidebar, width, x, zoom, last } = this.drag;
        const px = draggedWidth(sidebar, width, (event.position.x - x) / zoom);
        if (last === px) return;
        this.drag.last = px;
        run("layout.resize", { id, px });
      })
      .on_window_mouse_up("left", () => { this.drag = null; });
  }

  /** The theme's logo (logo.js), or a listening orb where that is an orb. */
  logo(t) {
    if (orbLogo(t)) return h_flex().size(28).items_center().justify_center().child(orb("harns-chrome", "listening"));
    return logo(t, agentsWorking()).rounded(5);
  }

  button(id, label, action, size = 26, tip = null) {
    const t = theme();
    return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  /**
   * Usage in the footer, at its right end, from the sidebar's shared reading: seven days of columns and today's tokens.
   * Resting on it a moment hangs the two-week card beside the sidebar, `edge` px away (the footer's padding), level
   * with it.
   */
  usage(t, edge) {
    const state = shared("usage.tokens");
    const days = (this.usageMemo = usageDays(state, this.usageMemo)).days;
    return div().id("usage-footer").relative().flex_none()
      .on_hover((on, cx) => {
        this.usageTimer?.cancel();
        if (on) this.usageTimer = cx.timer.after(450, cx => { this.usageOpen = true; cx.notify(); });
        else if (this.usageOpen) { this.usageOpen = false; cx.notify(); }
      })
      .child(usageSpark(t, days, { icon: "mods/harns-chrome/icons/coins.svg" }))
      .child(Popup.new("usage-footer-card", div()).absolute().top(-1).right(-1).size(1)
        .when(Boolean(this.usageOpen), pop => pop.content(div().pl(edge)
          .child(usageDetails(t, days, { icon: "mods/harns-chrome/icons/coins.svg", errors: state?.errors })))));
  }

  /**
   * The folded footer: one gear (with the update dot when an update is ready) that opens a small menu beside the rail
   * with what the open footer shows side by side: Settings, Add machine and harns's Settings. A pick, a press outside
   * or Escape closes it.
   */
  railMenu(t, ready, actions) {
    const item = (id, icon, name, action, extra = null) => h_flex().id(`rail-menu-${id}`).h(30).px(8).gap(10).items_center().rounded(6)
      .cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((e, cx) => { this.menuOpen = false; cx.notify(); action(e, cx); })
      .child(svg(`mods/harns-chrome/icons/${icon}.svg`).size(15).flex_none().text_color(t.muted))
      .child(div().flex_1().text_size(13).text_color(t.foreground).child(name))
      .when(Boolean(extra), el => el.child(extra));
    const gear = div().id("rail-gear").relative().size(28).flex().items_center().justify_center().rounded(7).cursor_pointer()
      .bg(this.menuOpen ? t.hover : "#00000000").text_color(this.menuOpen ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(ready ? "Settings · update ready" : "Settings")
      .child(svg("mods/harns-chrome/icons/settings.svg").size(15))
      .when(ready, el => el.child(div().absolute().top(3).right(3).size(6).rounded_full().bg(t.accent)));
    return Popover.new("rail-menu").open(Boolean(this.menuOpen)).anchor("bottom_left")
      .on_open_change((open, cx) => { this.menuOpen = open; cx.notify(); })
      .trigger(gear)
      .content(v_flex().w(210).ml(40).mb(-34).p(5).gap(1).rounded(9).border_1().border_color(t.border).bg(t.popover ?? t.raised).shadow_md()
        .child(item("settings", "settings", "Settings", actions.settings, ready
          ? h_flex().gap(5).items_center().child(div().size(6).rounded_full().bg(t.accent)).child(div().text_size(11).text_color(t.dim).child("update"))
          : null))
        .child(item("machine", "server", "Add machine", actions.machine))
        .child(item("harns", "harness-logo-mono", "harns settings", actions.harns)));
  }

  render() {
    const t = theme();
    if (props()?.divider) return this.divider(t, props().divider);
    const collapsed = narrow();
    if (props()?.footer) {
      const size = collapsed ? 24 : 28;
      const icon = (id, name, tip, action, dot = false) => div().id(id).relative().size(size).flex_none().flex().items_center().justify_center()
        .rounded(7).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(tip)
        .on_click(action).child(svg(`mods/harns-chrome/icons/${name}.svg`).size(15))
        .when(dot, el => el.child(div().absolute().top(3).right(3).size(6).rounded_full().bg(t.accent)));
      const ready = Boolean(updates().app.ready);
      const actions = {
        settings: () => run("app.settings"),
        machine: () => run("mod.open", { name: "machine-add" }),
        harns: () => openOverlay({ mod: "harns-settings", kind: "dialog", width: 760 }),
      };
      if (collapsed) return h_flex().size_full().bg(t.surface).items_center().justify_center().child(this.railMenu(t, ready, actions));
      const gear = icon("settings", "settings", ready ? "Settings · update ready" : "Settings", actions.settings, ready);
      const machine = icon("machine", "server", "Add machine", actions.machine);
      const harns = icon("harns-settings", "harness-logo-mono", "harns settings", actions.harns);
      return h_flex().size_full().bg(t.surface).items_center().gap(2).px(12).child(gear).child(machine).child(harns)
        .when(shared("harness.token-usage") !== false && usagePlace(shared("harness.usage")) === "footer", el => el.child(div().flex_1()).child(this.usage(t, 12)));
    }
    return h_flex().size_full().bg(t.surface).pl(collapsed ? 6 : 12).pr(10).gap(4).items_center().text_size(13.5)
      .when(collapsed, el => el.pl(0).pr(0).justify_center().child(this.button("sidebar-expand", this.logo(t), toggleSidebar, 28, "Expand sidebar").cursor_pointer()))
      .when(window()?.platform === "macos" && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center()
        .child(this.button("sidebar-collapse-logo", this.logo(t), toggleSidebar, 28, "Collapse sidebar"))
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child("harns"))))
      .when(!collapsed, el => el.child(this.button("home", svg("mods/harns-chrome/icons/home.svg").size(15), () => showHome(run, layout, setShared), 26, "Home")));
  }
}
