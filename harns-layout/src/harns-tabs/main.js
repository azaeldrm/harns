import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, window, shared, setShared, layout, settings, props } from "herdr";
import { theme } from "./desktop-theme.js";
import { find } from "./layout.js";
import { namedSession } from "./named.js";
import { brandIcons, isOpenCodeIcon } from "./tones.js";
import { ring } from "./working.js";
import { atHome, openNew, showWork } from "./open-home.js";
import { FOLDED_LEFT, FOLDED_RIGHT, bothHidden, rightFits, workspaceWidth } from "./responsive-sidebars.js";

/** The views the right sidebar offers: Stats while on, Files and Changes, and the Simulator on Windows and Linux while on. */
function enabledViews(w) {
  return [...(shared("harness.stats") !== false ? ["stats"] : []), ...(shared("workspace.panels") ?? ["files", "changes"]),
    ...(["windows", "linux"].includes(w?.platform) && shared("harness.simulator") !== false ? ["simulator"] : [])];
}

export default class Tabs extends View {
  /**
   * Keeps the right sidebar's view per space, and checks each second, hidden or not, whether the bar shows (fitBar) and
   * which view each space has (syncViews).
   * With `role: "right"` it is the right sidebar's header instead, and leaves the views to the tab bar.
   */
  init(_props, cx) {
    this.right = props()?.role === "right";
    this.pressed = null;
    if (this.right) return;
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    cx.timer.every(1000, () => { this.fitBar(); this.syncViews(); });
  }

  /**
   * Keeps the right sidebar's view per space (syncPanel) from what's on screen now. The tab bar runs it when it draws
   * and from its timer, which goes on while the bar is hidden (tabs off), so a space's view is kept either way.
   */
  syncViews() {
    if (this.right) return;
    const root = layout();
    this.syncPanel(spaces().find(p => p.active), find(root, "right"), find(root, "right-body"), enabledViews(window()));
  }

  /**
   * Shows the tab bar only with its tabs on (`harness.tabs`, off until set to true): off, the bar goes, its buttons
   * living in the right sidebar's header while that shows (Ctrl+Alt+B brings it back). Run each second, since a hidden
   * bar doesn't draw.
   */
  fitBar() {
    const bar = find(layout(), "tabs");
    if (!bar) return;
    const empty = shared("harness.tabs") !== true;
    if (empty && !bar.hidden) run("layout.hide", { id: "tabs" });
    else if (!empty && bar.hidden) run("layout.show", { id: "tabs" });
  }

  /**
   * Shows a picked view or closes the sidebar. A view recalled when changing spaces waits for enough room.
   */
  showView(view, recalled = false) {
    const root = layout();
    const folded = Boolean(view && recalled && !rightFits(workspaceWidth(settings), find(root, "sidebar"),
      find(root, "right"), shared(FOLDED_LEFT), shared(FOLDED_RIGHT) === true));
    if (folded !== (shared(FOLDED_RIGHT) === true)) setShared(FOLDED_RIGHT, folded || null);
    if (view) run("layout.select", { stack: "right-body", child: view });
    run(view && !folded ? "layout.show" : "layout.hide", { id: "right" });
  }

  /** What the right sidebar shows when nothing else is chosen: Stats, unless harns's Settings turn it off (then closed). */
  restingView() {
    return shared("harness.stats") === false ? null : "stats";
  }

  /**
   * Keeps the right sidebar's view per space (null when closed): switching spaces brings back the one that space had, its
   * resting view for a space that has none, and a change is kept for it. While Ctrl+B has both sidebars hidden it
   * waits, so a space switch doesn't open one.
   */
  syncPanel(space, right, body, enabled) {
    if (!space || !right || bothHidden(find(layout(), "sidebar"), right, shared)) return;
    const now = right.hidden && shared(FOLDED_RIGHT) !== true ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = space.id in this.panels ? this.panels[space.id] : this.restingView();
        const want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          this.showView(want, true);
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const home = atHome(layout);
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const on = c.active && !home;
      const agent = panes().find(p => p.tab === c.id && p.program?.agent);
      const program = agent?.program ?? panes().find(p => p.tab === c.id)?.program;
      const name = /^(tb)?\d+$/.test(c.name) ? namedSession(agent, agent?.terminal) || program?.name || "Terminal" : c.name;
      return h_flex().id(`tab-${c.id}`).h_full().px(14).gap(8).items_center().flex_none().text_size(12.8)
        .border_b(2).border_color(on ? t.accent : t.chrome).bg(t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else { run("tab.select", { id: c.id }); showWork(run, layout); }
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.icon.endsWith('.svg') && !brandIcons(t, program)
          ? svg(program.icon).size(14).text_color(on || isOpenCodeIcon(program.icon) ? t.foreground : t.muted)
          : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(ring("harns-tabs", t.working, 15, () => svg("mods/harns-tabs/icons/spinner.svg"))))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(on, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const right = find(root, "right"), body = find(root, "right-body");
    const enabled = enabledViews(w);
    if (!this.right) this.syncViews();
    const bg = this.right ? t.surface : t.chrome;
    const panelButton = (id, label, icon) => {
      const on = Boolean(right) && !right.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(this.right ? 6 : 8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : bg).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .when(this.right, el => el.tooltip(label))
        .on_click(() => this.showView(on ? (id === "stats" ? null : this.restingView()) : id)).child(svg(icon).size(14)).when(!this.right, el => el.child(label));
    };
    const panels = el => el.child(button("tab-new", "+", () => openNew(openOverlay)))
      .when(enabled.includes("stats"), el => el.child(panelButton("stats", "Stats", "mods/harns-tabs/icons/gauge.svg")))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(enabled.includes("simulator"), el => el.child(panelButton("simulator", "Simulator", "mods/harns-tabs/icons/smartphone.svg")));
    const windowButtons = el => el.when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/harns-tabs/icons/win-min.svg").size(16) : "−", () => run("window.minimize")))
      .child(button("maximize", w.platform === "windows" ? svg(`mods/harns-tabs/icons/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
      .child(button("close-window", w.platform === "windows" ? svg("mods/harns-tabs/icons/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
    if (this.right) {
      return h_flex().size_full().min_w(0).px(10).gap(3).items_center().bg(bg)
        .when(true, panels).child(div().flex_1()).when(true, windowButtons);
    }
    const handedOver = Boolean(right) && !right.hidden;
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().children(shown.map(item)))
      .when(!handedOver, el => windowButtons(panels(el)));
  }
}
