import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, run } from "herdr";
import { theme } from "../desktop-theme.js";
import { ICONS } from "../common.js";
import { brandIcons, isOpenCodeIcon } from "../tones.js";
import { ring } from "../working.js";

export { COLUMN_MAX as COLUMN } from "../chat-column.js";

/** How far the chat's backdrop fades into the page background at the top and bottom edges of the pane, in px. */
export const EDGE_FADE = 32;

/**
 * A fade `height` px tall from the page's `color` at the pane's edge (`down`: its bottom; else its top) to clear towards
 * the middle: a step per pixel, so it reads as smooth over the backdrop (herdr's `bg` takes flat colors only, no
 * gradient).
 */
export function fade(color, down, height = EDGE_FADE) {
  const steps = height;
  return v_flex().absolute().left(0).right(0).h(height).when(down, el => el.bottom(0)).when(!down, el => el.top(0))
    .children(Array.from({ length: steps }, (_, i) => div().w_full().flex_1().bg(color).opacity(down ? (i + 1) / steps : (steps - i) / steps)));
}

export function icon(name, size, color) { return svg(`${ICONS}/${name}.svg`).size(size).flex_none().text_color(color); }
export function mono() { return settings().font_family || settings().font || "JetBrains Mono"; }

/** A program's icon, as herdr's program table says to draw it, in its own colours under a theme that shows them. */
export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  const t = theme();
  if (isOpenCodeIcon(p.icon)) return svg(p.icon).size(size).flex_none().text_color(t.foreground);
  const tint = !brandIcons(t, p) && (p.tint || (t.omarchyColors && p.icon.endsWith(".svg")));
  return tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).size(size).flex_none();
}

/** A pane's split right, split down, zoom and close buttons, for a header shown while it's hovered. */
export function paneButtons(t, pane, zoomed, prefix) {
  const button = (id, glyph, command, args) => div().id(`${prefix}-${id}`).p(3).rounded(4).flex_none().cursor_pointer()
    .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
    .child(svg(`${ICONS}/${glyph}.svg`).size(14));
  return [
    button("split-right", "split-right", "pane.split", { direction: "right", pane }),
    button("split-down", "split-down", "pane.split", { direction: "down", pane }),
    button("zoom", zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }),
    button("close", "close", "pane.close", { pane }),
  ];
}

/** An agent's status in a header: a spinner while working, "Needs you" when blocked, a dot when done. */
export function statusBadge(t, status) {
  if (status === "working") return ring("agent-chat", t.working, 12, () => svg(`${ICONS}/spinner-tight.svg`));
  if (status === "blocked") return div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26")
    .text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you");
  if (status === "done") return div().size(7).flex_none().rounded(4).bg(t.done);
  return null;
}

/** The Chat | Terminal switch: the shown view highlighted, the other one switches when clicked. */
export function viewToggle(t, shown, prefix, toChat, toTerminal) {
  const segment = (id, label, selected, go) => div().id(`${prefix}-${id}`).px(10).h(24).flex().items_center().rounded(6)
    .text_size(12.5).text_color(selected ? t.foreground : t.muted).when(selected, el => el.bg(t.selected))
    .when(!selected, el => el.cursor_pointer().hover(s => s.text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); go(cx); }))
    .child(label);
  return h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.surface).border_1().border_color(t.border)
    .child(segment("chat", "Chat", shown === "chat", toChat))
    .child(segment("terminal", "Terminal", shown === "terminal", toTerminal));
}

/** A time as the clock shows it (3:42 PM). */
export function clock(ms) {
  const d = new Date(ms), h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** A row that opens and closes: an icon, its title, and a chevron saying which way it's set. */
export function disclosure(t, glyph, title, open) {
  return h_flex().h(30).gap(8).items_center().text_size(13.5).text_color(open ? t.foreground : t.muted)
    .child(icon(glyph, 14, t.muted))
    .child(div().flex_shrink(1).min_w(0).truncate().child(title))
    .child(icon(open ? "chevron-down" : "chevron-right", 13, t.dim));
}

/** A message from the person: right-aligned, in a rounded bubble up to `width`. */
export function bubble(t, width, body) {
  return h_flex().w_full().justify_end()
    .child(div().max_w(width).px(16).py(11).rounded(18).bg(t.raised).text_size(15).text_color(t.foreground).child(body));
}

/** A small key-like button, as the question card uses for ←, ↑, Esc and the like. */
export function keyButton(t, id, label, onClick, accent = false) {
  return div().id(id).h(24).px(9).flex().items_center().rounded(6).cursor_pointer()
    .border_1().border_color(accent ? t.accent : t.border).bg(t.background).text_size(12).text_color(t.foreground)
    .hover(s => s.bg(t.hover)).on_click(onClick).child(label);
}

/** A multi-select row's box. */
export function checkbox(t, checked) {
  return div().flex_none().size(12).flex().items_center().justify_center().rounded(3).border_1()
    .border_color(checked ? t.accent : t.dim).bg(checked ? t.accent : t.background)
    .text_size(9).text_color(t.background).child(checked ? "✓" : "");
}
