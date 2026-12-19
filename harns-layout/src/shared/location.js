import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec } from "herdr";
import { pullRequests } from "./pull-request.js";
import { openUrl } from "./open-url.js";

/** The open pull requests read for the bars, shared by every copy that shows a place. */
const prs = pullRequests(exec);

/** Resolves when a pull request read lands, so a bar showing the place draws it (pull-request.js's landing). */
export const pullRequestLanded = () => prs.landing();

/**
 * Where the work in front is, from herdr's `spaces`, `panes` and `focused` and the shared local label: the active
 * space's machine (null for this computer) and its name to show, the focused pane's folder (its path and last part)
 * and branch, that branch's open pull request (pull-request.js's read) and when it's next read (`prAgainAt`).
 */
export function shownPlace({ spaces, panes, focused, shared }) {
  const space = spaces().find(s => s.active);
  const machine = space?.machine ?? null;
  const focus = focused();
  const all = panes();
  const pane = all.find(p => p.pane === focus?.pane) ?? all.find(p => p.focused);
  const cwd = focus?.cwd ?? pane?.cwd ?? space?.folder;
  const folder = String(cwd ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
  const branch = pane?.branch ?? space?.branch ?? null;
  return {
    space, machine, cwd, folder, branch,
    name: machine ?? shared("machine.local-label") ?? "This computer",
    pr: prs.read(machine, cwd, branch),
    prAgainAt: prs.nextReadAt(machine, cwd, branch),
  };
}

/**
 * The place (shownPlace) as the bars show it, in `t.muted` with 13 px icons from `icons` (the calling mod's paths for
 * monitor, hard-drive, folder, branch and pull-request): the machine, the folder, the branch, then the open pull
 * request as its number and title (cut short), which opens on GitHub. `id` names the pull request's element.
 */
export function placeRow(t, place, icons, id) {
  const label = (icon, text) => h_flex().flex_none().gap(6).items_center().child(svg(icon).size(13)).child(text);
  const { pr } = place;
  return h_flex().min_w(0).gap(16).items_center().text_size(11.8).text_color(t.muted)
    .child(label(place.machine ? icons["hard-drive"] : icons.monitor, place.name))
    .when(Boolean(place.folder), el => el.child(label(icons.folder, place.folder)))
    .when(Boolean(place.branch), el => el.child(label(icons.branch, place.branch)))
    .when(Boolean(pr), el => el.child(h_flex().id(id).min_w(0).gap(6).items_center().px(5).h(20).rounded(5).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(`#${pr.number} ${pr.title} · open on GitHub`)
      .on_click(() => openUrl(pr.url))
      .child(svg(icons["pull-request"]).size(13).flex_none().text_color(t.accent))
      .child(div().flex_none().text_color(t.foreground).child(`#${pr.number}`))
      .child(div().min_w(0).max_w(320).truncate().child(pr.title))));
}
