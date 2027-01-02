import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { remainingColor } from "./tones.js";
import { current } from "./usage.js";

const MARKS = { Claude: "icons/claude.svg", Codex: "brand-assets/chatgpt-knot.svg", Antigravity: "icons/antigravity.svg", OpenCode: "icons/opencode.svg" };

/** Other limits of the same account in `windowName`, for a meter's tooltip (" · Claude and GPT models 88% left"). */
function alsoLeft(reading, windowName) {
  return (reading?.also ?? []).map(g => [g.name, current(g[windowName])]).filter(([, w]) => w).map(([name, w]) => ` · ${name} ${Math.round(100 - w.used)}% left`).join('');
}

/**
 * Whether the quota bars show, all together (shared `harness.quota`); until it's set, as the per-service switches it
 * replaced left them (hidden only when all three were off), and hidden when none of those was ever set either.
 */
export function quotaShown(shared) {
  const all = shared("harness.quota");
  if (all !== undefined && all !== null) return all !== false;
  const old = ["claude", "codex", "antigravity"].map(id => shared(`harness.quota.${id}`));
  if (old.every(v => v === undefined || v === null)) return false;
  return !old.every(v => v === false);
}

/**
 * The services whose bars show, from shared `machine.usage` (`usage`), when the bars show at all (quotaShown): Claude
 * and Codex, and Antigravity and OpenCode where installed.
 */
function shownServices(usage, shared) {
  if (!quotaShown(shared)) return [];
  return [
    "Claude",
    "Codex",
    Boolean(usage.Antigravity) && usage.Antigravity.error !== "Not installed" && "Antigravity",
    Boolean(usage.OpenCode) && usage.OpenCode.error !== "Not installed" && "OpenCode",
  ].filter(Boolean);
}

/** One service's limit in `windowName`, and what its tooltip says: how much is left, or why it's unknown, and the reset. */
function meter(usage, name, label, windowName) {
  const limit = current(usage[name]?.[windowName]);
  const known = Number.isFinite(limit?.used);
  const left = known ? Math.max(0, Math.min(100, 100 - limit.used)) : 0;
  const clock = epoch => new Date(epoch * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const tip = `${name} ${label}: ${known ? `${Math.round(left)}% left` : `unavailable${usage[name]?.error ? ` · ${usage[name].error.toLowerCase()}` : ""}`}${limit?.resetsAt ? ` · resets ${clock(limit.resetsAt)}` : ""}${alsoLeft(usage[name], windowName)}`;
  return { known, percent: left, tip };
}

/** A bar `width` px wide, filled to the share left in the theme's range colour, and solid under 10%. */
function bar(t, { known, percent }, width, opacity) {
  return div().w(width).h(4).rounded(2).bg(t.border)
    .when(known, el => el.child(div().w(`${percent}%`).h(4).rounded(2).bg(remainingColor(t, percent)).opacity(percent < 10 ? 1 : opacity)));
}

/**
 * The quota bars in a row, as the status bar shows them: each service's mark and its 5-hour bar (44 ×
 * 4 px), its 7-day one while hovered (`view.usageHover`, redrawn on the change), with a tooltip. `prefix` keeps the
 * elements' ids apart.
 */
export function quotaBars(t, view, { shared, prefix }) {
  const usage = shared("machine.usage") ?? {};
  return h_flex().flex_none().gap(18).items_center().children(shownServices(usage, shared).map(name => {
    const weekly = view.usageHover === name;
    const m = meter(usage, name, weekly ? "7d" : "5h", weekly ? "sevenDay" : "fiveHour");
    return h_flex().id(`${prefix}-usage-${name.toLowerCase()}`).flex_none().gap(8).items_center()
      .on_hover((on, cx) => {
        if (on) view.usageHover = name;
        else if (view.usageHover === name) view.usageHover = null;
        cx.notify();
      })
      .child(svg(MARKS[name]).size(14).flex_none().text_color(t.muted))
      .child(h_flex().flex_none().gap(4).items_center().tooltip(m.tip)
        .child(div().w(14).flex_none().text_size(9).text_color(t.dim).child(weekly ? "7d" : "5h"))
        .child(bar(t, m, 44, weekly ? 0.5 : 1)));
  }));
}
