import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, panes, focused, run, window, shared, setShared, layout, nextCommand } from "herdr";
import { theme } from "./desktop-theme.js";
import { find } from "./layout.js";
import { toggleSidebars } from "./responsive-sidebars.js";

import MachineData from "./machine-data.js";
import { quotaBars } from "./quota-bars.js";
import { placeRow, shownPlace } from "./location.js";

const PLACE_ICONS = {
  monitor: "mods/harns-status/icons/monitor.svg", "hard-drive": "mods/harns-status/icons/hard-drive.svg",
  folder: "mods/harns-status/icons/folder.svg", branch: "mods/harns-status/icons/branch.svg",
  "pull-request": "mods/harns-status/icons/git-pull-request.svg",
};

export default class WorkspaceStatus extends MachineData {
  /**
   * Redraws the bar once a second, for the shown machine, folder, branch and its open PR. It also takes
   * `harns-status.toggle-sidebars` (Ctrl+B): a key command needs a shown copy, and the bar stays while both sidebars
   * and the tab bar are hidden.
   */
  init(props, cx) {
    super.init(props, cx);
    if (shared("harness.status") === false) run("layout.hide", { id: "status" });
    cx.timer.every(1000, cx => cx.notify());
    cx.spawn(async () => {
      for (;;) {
        if (await nextCommand() === "toggle-sidebars") this.toggleBoth();
      }
    });
  }

  /**
   * Hides both sidebars for the work area alone, or brings back the ones that were open. With none kept, the right one
   * comes back with Stats while that's on.
   */
  toggleBoth() {
    const root = layout();
    toggleSidebars({ sidebar: find(root, "sidebar"), right: find(root, "right"),
      rightView: shared("harness.stats") === false ? null : "stats", shared, setShared, run });
  }

  render() {
    const t = theme();
    const all = spaces();
    const place = shownPlace({ spaces, panes, focused, shared });
    const machine = all.find(s => s.active)?.machine ?? null;
    const machineOf = new Map(all.map(s => [s.id, s.machine]));
    const list = agents().filter(a => machineOf.get(a.space) === machine);
    const needs = list.filter(a => a.status === "blocked").length;
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.surface).text_size(11.8).text_color(t.muted)
      .child(placeRow(t, place, PLACE_ICONS, "bottom-pr"))
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} needs you`)))
      .child(div().flex_1())
      .child(quotaBars(t, this, { shared, prefix: "bottom" }))
      .when(shared("harness.commands-hint") === true, el => el.child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(`${window()?.platform === "macos" ? "⌘" : "Ctrl"} Shift P  commands`)));
  }
}
