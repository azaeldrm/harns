import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { formatTokens } from "./token-usage.js";
import { overlay } from "./tones.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day's square, and the least room between two, in design px. */
export const SQUARE = 8;
export const GAP = 3;

/** A day as its square's tooltip names it, "Mon 8 Dec", spelled out by hand: herdr's scripts have no `Intl` for dates. */
function dayName(start) {
  const d = new Date(start);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/**
 * The activity chart (`chart` from activityWeeks): a square per day (`square` px, default SQUARE, `gap` px apart in a
 * week, default GAP), a column per week spread across the row, empty days in the theme's `raised` and busier ones in four steps from the sidebar's `surface`
 * to its `accent`, so each theme colours it; each square's tooltip gives its day and tokens. `total` (on by default)
 * puts the shown weeks' total under them.
 */
export function activityChart(t, chart, { square = SQUARE, gap = GAP, total = true } = {}) {
  const steps = [0.25, 0.5, 0.75, 1].map(share => overlay(t.accent, t.surface, share));
  const cell = d => d
    ? div().id(`activity-${d.key}`).size(square).rounded(2).bg(d.level ? steps[d.level - 1] : t.raised)
      .tooltip(`${dayName(d.start)}: ${d.tokens ? `${formatTokens(d.tokens)} tokens` : "no activity"}`)
    : div().size(square);
  return v_flex().w_full().flex_none().gap(6)
    .child(h_flex().w_full().justify_between().children(chart.weeks.map(week => v_flex().gap(gap).children(week.map(cell)))))
    .when(total, el => el.child(div().text_size(10).text_color(t.dim).child(`${formatTokens(chart.total)} tokens in ${chart.weeks.length} weeks`)));
}
