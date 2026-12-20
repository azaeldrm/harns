import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessionOf } from "../common.js";
import { menuItems, menuFor, typedInFull, withItem, parseSkills, parseWhere } from "../model/skills.js";
import { readSkills } from "./session-reader.js";
import { mono } from "../ui/primitives.js";

const ROWS = 8;
const FRESH_MS = 30000;

/** "3 skills · 12 commands", leaving out a kind with none. */
function countOf(items) {
  const n = kind => items.filter(i => i.kind === kind).length, say = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
  return [n("skill") && say(n("skill"), "skill"), n("command") && say(n("command"), "command")].filter(Boolean).join(" · ");
}

export class SkillMenu {
  /**
   * The list of an agent's skills and commands above the reply box, as the agent's own terminal offers them. `host` is the composer:
   * its `input` and `keepDraft`. Lists load in the background and filter in memory, so typing never waits.
   */
  constructor(host) {
    this.host = host;
    this.lists = new Map();
    this.index = 0;
  }

  /**
   * Keeps the shown agent's list fresh: on switching to it, when its session starts, and every so often while the menu
   * shows. Defers the background warm while the session's initial read is still finding its log path, so cold opens
   * don't run the skills scan twice back-to-back.
   */
  warm(t, path, cx, findingPath = false) {
    if (!t?.harness.skills && !t?.harness.commands) return;
    const key = sessionOf(t), have = this.lists.get(key);
    const open = Boolean(this.view(t));
    if (!path && !open && findingPath && !have) return;
    if (have && (have.loading || (have.path === path && (!open || Date.now() - have.at < FRESH_MS)))) return;
    const entry = { items: have?.items ?? menuItems(t.harness), at: have?.at ?? 0, path, loading: true };
    this.lists.set(key, entry);
    cx.spawn(async cx => {
      const r = await readSkills(t, path).catch(() => null);
      if (r?.code === 0) entry.items = menuItems(t.harness, parseSkills(r.stdout), parseWhere(r.stdout));
      entry.at = Date.now(); entry.loading = false;
      cx.notify();
    });
  }

  /** When the open menu's list goes stale and warm() loads it again (an ms timestamp), or null. */
  wakeAt(t) {
    const have = t ? this.lists.get(sessionOf(t)) : null;
    return have && !have.loading && this.view(t) ? have.at + FRESH_MS : null;
  }

  /** What the menu shows now: the token being typed and its matches, or null when it's closed. */
  view(t) {
    if (!t?.harness.skills && !t?.harness.commands) return null;
    const text = this.host.input.value();
    if (text === this.dismissed) return null;
    const v = menuFor(t.harness, this.lists.get(sessionOf(t))?.items ?? menuItems(t.harness), text);
    if (!v) return null;
    if (v.token.query !== this.lastQuery) { this.lastQuery = v.token.query; this.index = 0; }
    this.index = Math.min(this.index, v.items.length - 1);
    return v;
  }

  /** ↑ or ↓ while it's open moves the selection, wrapping; false when it's closed. */
  move(t, dir, cx) {
    const v = this.view(t);
    if (!v) return false;
    this.index = (this.index + dir + v.items.length) % v.items.length;
    cx.notify();
    return true;
  }

  /** Enter: as accept, but a command already typed in full is left to be sent. */
  enter(t, cx) {
    const v = this.view(t);
    return v && typedInFull(this.host.input.value(), v.items[this.index]) ? false : this.accept(t, cx);
  }

  /** Puts the skill or command in the box; false when the menu is closed. */
  accept(t, cx, index = this.index) {
    const v = this.view(t);
    if (!v) return false;
    const text = withItem(this.host.input.value(), v.token, v.items[index]);
    this.host.setText(text);
    this.host.input.focus();
    this.host.keepDraft(cx);
    cx.notify();
    return true;
  }

  /** Esc closes it until the text changes; false when it's closed. */
  dismiss(t, cx) {
    if (!this.view(t)) return false;
    this.dismissed = this.host.input.value();
    cx.notify();
    return true;
  }

  /**
   * The menu, floating above the box so the conversation doesn't move; null when it's closed. Not `floating`, it takes
   * its own room where it's put: a dialog as tall as its content would cut it off.
   */
  render(t, active, floating = true) {
    const v = this.view(active);
    if (!v) return null;
    const first = Math.max(0, Math.min(this.index - Math.floor(ROWS / 2), v.items.length - ROWS));
    return v_flex().id("skill-menu").when(floating, el => el.absolute().bottom_full().left(0).right(0).mb(6)).when(!floating, el => el.w_full().mt(8)).p(4).rounded(14).border_1().border_color(t.border).bg(t.surface)
      .children(v.items.slice(first, first + ROWS).map((s, i) => {
        const at = first + i, chosen = at === this.index;
        return h_flex().id(`skill-${s.name}`).w_full().h(32).px(10).gap(12).items_center().rounded(9).cursor_pointer().border_1().border_color(chosen ? t.accent : "#00000000")
          .when(chosen, el => el.bg(t.raised)).hover(st => st.bg(t.raised))
          .on_click((_e, cx) => { cx.stop_propagation(); this.accept(active, cx, at); })
          .child(div().flex_none().text_size(13).font_family(mono()).text_color(chosen ? t.accent : t.foreground).child(s.text))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(chosen ? t.foreground : t.muted).child(s.description))
          .when(s.source === "project", el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(s.source)));
      }))
      .child(div().w_full().px(10).pt(4).pb(2).text_size(11).text_color(t.dim)
        .child(`${countOf(v.items)} · ↑↓ to choose · Enter or Tab to insert · Esc to close`));
  }
}
