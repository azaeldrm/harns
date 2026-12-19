import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { formatTokens } from "./token-usage.js";
import { activityColor, activityDetail } from "./stats-parts.js";

/** A day's square, and the least room between two, in design px. */
export const SQUARE = 8;
export const GAP = 3;

/**
 * The activity chart (`chart` from activityWeeks): a square per day (`square` px, default SQUARE, `gap` px apart in a
 * week, default GAP), a column per week spread across the row, empty days in the theme's `raised` and busier ones in four steps from the sidebar's `surface`
 * to its `accent`, so each theme colours it; each square's tooltip gives its day and tokens. `total` (on by default)
 * puts the shown weeks' total under them.
 */
export function activityChart(t, chart, { square = SQUARE, gap = GAP, total = true } = {}) {
  const cell = d => d
    ? div().id(`activity-${d.key}`).size(square).rounded(2).bg(activityColor(t, d)).tooltip(activityDetail(d))
    : div().size(square);
  return v_flex().w_full().flex_none().gap(6)
    .child(h_flex().w_full().justify_between().children(chart.weeks.map(week => v_flex().gap(gap).children(week.map(cell)))))
    .when(total, el => el.child(div().text_size(10).text_color(t.dim).child(`${formatTokens(chart.total)} tokens in ${chart.weeks.length} weeks`)));
}
