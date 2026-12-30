import { div, svg } from "gpui-kit";
import { v_flex, h_flex, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { ICONS } from "../common.js";
import { COLUMN } from "../ui/primitives.js";
import { designPx, designHeight } from "../measure.js";
import { endOf, LINES, markedAt, moveGlide, pageOf, pressGlide, shiftAt } from "../paging.js";

const FADE = 32;
const TAIL = FADE;
/** Rows the top fade is stacked from: half-px bands, so the gradient has no visible steps at the app's zoom. */
const FADE_ROWS = FADE * 2;
const MEASURE_AT_ONCE = 12;
/** How many rows past the viewport (or near-bottom window) the measurer prepares ahead of scrolling. */
const MEASURE_OVERSCAN = 6;
/** How many measured row heights stay cached across session switches before oldest entries are evicted. */
const HEIGHTS_KEPT = 2000;

/** How long a row stays in the measurer after its height last changed, in ms: herdr lays markdown out once it's parsed. */
const SETTLE = 500;
/** How many rows the measurer draws in one render, those on screen aside: all of a long chat's is past herdr's limit. */
const MEASURED_ROWS = 48;
/** Slack in ms when coalescing per-row settle timers into one delayed redraw. */
const SETTLE_SLACK = 50;
/** How long a frame of a glide stays, in ms. */
const FRAME = 16;
/**
 * How long after the list last moved (scrolled, glided, grew) its tick keeps checking what's on screen, in ms: herdr
 * lays a scroll out after the event that asked for it, and a trackpad's glide goes on after the fingers lift.
 */
const MOVE_SETTLE = 300;

/** Keeps a plain insertion-ordered cache object at or below `max` entries, dropping the oldest keys first. */
function trimCache(obj, max) {
  const keys = Object.keys(obj);
  if (keys.length <= max) return;
  for (let i = 0; i < keys.length - max; i++) delete obj[keys[i]];
}

/**
 * The shade hanging from the top of the list under the header: solid at the top edge and easing to clear over FADE px.
 * The ease (`1 - t³`) keeps the top dark long enough that rows cut off at the list's top edge never show a sliced line,
 * then lets content emerge smoothly. Herdr's `bg` takes flat colors only, so it is a stack of flat rows, FADE_ROWS of
 * them; `down` puts it at the bottom edge instead.
 */
function fade(color, down = false) {
  return v_flex().absolute().left(0).right(0).h(FADE).when(down, el => el.bottom(0)).when(!down, el => el.top(0))
    .children(Array.from({ length: FADE_ROWS }, (_, i) => {
      const t = i / (FADE_ROWS - 1);
      return div().w_full().flex_1().bg(color).opacity(1 - t * t * t);
    }));
}

const TURN_GAP = 32;
const gapBefore = m => m.turnGap ? TURN_GAP : m.kind === "copy" || m.kind === "diagram-tools" ? 4 : m.kind === "step" ? 0 : 10;

export class ChatList {
  /** The conversation's scrolling list: row heights, measuring, and staying at the newest message. */
  constructor() {
    this.scroll = VirtualListScrollHandle.new();
    this.following = true; this.visibleStart = 0; this.visibleEnd = 0; this.rowCount = 0; this.above = false;
    this.needsScroll = true; this.scrollAskedAt = Date.now(); this.lastAsk = Date.now(); this.laidOut = 0;
    this.pendingCount = -1; this.settling = true; this.isEmpty = true;
    this.heights = {}; this.changedAt = {}; this.lastHeight = {}; this.slotHeight = {}; this.measuredAt = "";
    this.listH = 0; this.sig = ""; this.settledSig = "";
    this.sizes = []; this.gaps = []; this.keys = []; this.markAt = null; this.gliding = null; this.shownAt = 0;
    this.movedAt = 0; this.settleDue = 0; this.settleToken = 0;
  }

  /**
   * When the view's tick next has to run tick() (an ms timestamp, or null): at once while a scroll waits to land or a
   * conversation is settling, and every tick for MOVE_SETTLE after the list moved, so `following` and `above` catch up
   * with what's on screen. Nothing while it's empty, as nothing is drawn to land on.
   */
  wakeAt(now) {
    if (this.isEmpty) return null;
    if ((this.following && this.needsScroll) || this.settling) return now;
    return now - this.movedAt < MOVE_SETTLE ? now : null;
  }

  /** Page Up (dir -1) or Page Down (+1), pressed or repeating: a glide of a screen. */
  page(dir, cx) {
    this.glide(dir, cx, pageOf(this.viewHeight()));
  }

  /**
   * A glide's key is pressed, or repeats: the conversation goes up (dir -1) or down (+1) smoothly by its `kind`, and on
   * until it's let go.
   */
  glide(dir, cx, kind = LINES) {
    if (this.settling || this.isEmpty) return;
    const going = this.gliding, at = going?.at ?? this.scroll.offset().y;
    const glide = pressGlide(going, at, endOf(this.sizes, this.viewHeight()), kind, dir, Date.now());
    if (!going && Math.abs(glide.target - at) < 1) return;
    this.gliding = glide; this.following = false; this.needsScroll = false;
    if (!going) { this.shownAt = at; cx.timer.after(FRAME, cx => this.glideOn(cx)); }
  }

  /** The glide's key is let go. */
  endGlide() {
    if (this.gliding) this.gliding.pressedAt = null;
    this.movedAt = Date.now();
  }

  /**
   * The glide's next frame, until it arrives or the list is scrolled some other way (once the last one is drawn). The
   * list is next drawn with a marker row (markedAt) to scroll to, and once more without it when the glide is over.
   */
  glideOn(cx) {
    if (!this.gliding) return;
    const moved = this.markAt === null && Math.abs(this.scroll.offset().y - this.shownAt) > 2;
    this.gliding = moved || this.settling ? null : moveGlide(this.gliding, endOf(this.sizes, this.viewHeight()), Date.now());
    this.movedAt = Date.now();
    if (!this.gliding) { cx.notify(); return; }
    this.shownAt = this.markAt = Math.round(this.gliding.at);
    cx.notify();
    cx.timer.after(FRAME, cx => this.glideOn(cx));
  }

  /** Pointer y inside row `index` (past its top gap), in design px, or NaN when unknown. */
  rowY(index) {
    if (!Number.isFinite(this.pointerY) || index < 0 || index >= this.gaps.length) return NaN;
    let top = 0;
    for (let i = 0; i < index; i++) top += this.sizes[i];
    return this.pointerY + this.scroll.offset().y - top - this.gaps[index];
  }

  /** Scrolls along with what's on screen when the rows above it, `was` before, turn out taller or shorter. */
  keepPlace(was, cx) {
    if (this.following || this.settling || !was.keys.length) return;
    const from = this.markAt ?? this.scroll.offset().y, by = shiftAt(was, this, from);
    if (Math.abs(by) < 1) return;
    this.markAt = from + by; this.shownAt += by;
    if (this.gliding) { this.gliding.at += by; this.gliding.target += by; }
    cx.timer.after(FRAME, cx => cx.notify());
  }

  /** How much of the conversation is on screen, in px. */
  viewHeight() {
    return this.scroll.viewport_size().height;
  }

  /** Keeps the chat at its newest message. */
  follow(restart = false) {
    this.following = true;
    this.lastAsk = Date.now();
    this.gliding = null; this.markAt = null;
    if (!this.needsScroll || restart) { this.needsScroll = true; this.scrollAskedAt = Date.now(); }
  }

  /** Another conversation is shown: hidden until its newest messages are measured and in view. */
  reset() {
    this.needsScroll = false; this.settling = true; this.pendingCount = -1;
    this.visibleStart = 0; this.visibleEnd = 0; this.slotHeight = {};
    this.settleDue = 0; this.settleToken++;
    this.follow();
  }

  /** Schedules one redraw after the latest measured row settles, instead of one timer per row. */
  scheduleSettle(cx, now) {
    const due = now + SETTLE + 100;
    if (this.settleDue && due - this.settleDue <= SETTLE_SLACK) return;
    this.settleDue = due;
    const token = ++this.settleToken;
    cx.timer.after(SETTLE + 100, cx => {
      if (this.settleToken !== token) return;
      this.settleDue = 0;
      cx.notify();
    });
  }

  /** Stores a measured row height, refreshing LRU recency and capping cache growth. */
  recordHeight(k, rowKey, height, now, slot = "") {
    const fresh = !(k in this.heights);
    delete this.heights[k];
    this.heights[k] = height;
    delete this.lastHeight[rowKey];
    this.lastHeight[rowKey] = height;
    delete this.changedAt[k];
    this.changedAt[k] = now;
    if (slot) this.slotHeight[slot] = height;
    if (fresh) {
      trimCache(this.heights, HEIGHTS_KEPT);
      trimCache(this.changedAt, HEIGHTS_KEPT);
      trimCache(this.lastHeight, HEIGHTS_KEPT);
    }
  }

  /** Back to Chat from elsewhere: to the newest message, hidden until it lands if anything changed. */
  revisit() {
    if (this.sig !== this.settledSig) this.settling = true;
    this.follow(true);
  }

  /**
   * The scrolling part of the view's timer: lands a pending scroll, then keeps `following` (at the newest message) and
   * `above` (messages out of sight above) true to what's on screen. Herdr draws a row past the screen's end, so the last
   * one being drawn isn't enough to follow again.
   */
  tick(cx) {
    if (this.following && this.needsScroll) {
      const drawn = this.laidOut >= this.lastAsk;
      if (drawn && (this.pendingCount === 0 || Date.now() - this.scrollAskedAt > 1500)) {
        this.needsScroll = false;
        this.settledSig = this.sig;
        if (!this.isEmpty) this.settling = false;
        this.scroll.scroll_to_bottom();
      }
      cx.notify();
      return;
    }
    if (this.settling) { if (!this.isEmpty) this.follow(); return; }
    if (this.gliding) return;
    const back = () => endOf(this.sizes, this.viewHeight()) - this.scroll.offset().y <= TAIL;
    const atBottom = this.isEmpty || this.rowCount === 0 || (this.visibleEnd >= this.rowCount && (this.following || back()));
    const above = !this.isEmpty && this.visibleStart > 0;
    if (atBottom !== this.following || above !== this.above) { this.following = atBottom; this.above = above; cx.notify(); }
  }

  /**
   * The list's body and its off-screen measurer (null when nothing needs measuring). `onScroll(cx)` hears the wheel or
   * trackpad scroll it, after the list has taken it, so the view's tick can follow what's on screen.
   */
  render(cx, { rows, empty, t, inner, pad = 24, zoom, heightKey, waitsFor, prepare, row, onItemClick, canJump, beforeScroll, onScroll }) {
    this.isEmpty = empty;
    const measuredAt = `${inner}@${window.rem_size()}`;
    if (measuredAt !== this.measuredAt) { this.heights = {}; this.changedAt = {}; this.lastHeight = {}; this.slotHeight = {}; this.measuredAt = measuredAt; }
    const now = Date.now();
    const slotOf = (m, i) => `${i}:${m.kind}:${m.role ?? ""}`;
    const hKeys = rows.map(heightKey);
    const gaps = rows.map(gapBefore);
    const sizes = rows.map((m, i) => (this.heights[hKeys[i]] ?? this.lastHeight[m.key] ?? this.slotHeight[slotOf(m, i)] ?? 40) + gaps[i]);
    let bottom = rows.length;
    for (let h = 0; bottom > 0 && h < (this.listH || 900) + 240; ) h += sizes[--bottom];
    const hasVisible = this.visibleEnd > this.visibleStart;
    const visLo = hasVisible ? Math.max(0, this.visibleStart - MEASURE_OVERSCAN) : rows.length;
    const visHi = hasVisible ? Math.min(rows.length, this.visibleEnd + MEASURE_OVERSCAN) : 0;
    const wantBottom = this.following || this.needsScroll || !hasVisible;
    const nearLo = wantBottom ? Math.max(0, bottom - MEASURE_OVERSCAN) : rows.length;
    const nearHi = wantBottom ? rows.length : 0;
    const inWindow = i => (i >= visLo && i < visHi) || (i >= nearLo && i < nearHi);
    const settling = [], onScreen = [], nearby = [], seenKeys = new Set();
    for (let i = 0; i < rows.length; i++) {
      if (!inWindow(i)) continue;
      const m = rows[i];
      if (prepare) {
        prepare(m);
        hKeys[i] = heightKey(m);
        sizes[i] = (this.heights[hKeys[i]] ?? this.lastHeight[m.key] ?? this.slotHeight[slotOf(m, i)] ?? 40) + gaps[i];
      }
      const k = hKeys[i];
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      if (k in this.heights) {
        this.slotHeight[slotOf(m, i)] = this.heights[k];
        if (now - (this.changedAt[k] ?? 0) < SETTLE) settling.push({ m, k, slot: slotOf(m, i) });
      } else if (hasVisible && i >= this.visibleStart && i < this.visibleEnd) {
        onScreen.push({ m, k, slot: slotOf(m, i) });
      } else {
        nearby.push({ m, k, slot: slotOf(m, i) });
      }
    }
    const room = Math.min(MEASURE_AT_ONCE, Math.max(0, MEASURED_ROWS - settling.length));
    const shown = onScreen.slice(-MEASURE_AT_ONCE);
    const extra = room > shown.length ? nearby.slice(-(room - shown.length)) : [];
    const pending = [...settling, ...shown, ...extra];
    const was = { keys: this.keys, sizes: this.sizes };
    this.sizes = [...sizes, TAIL]; this.gaps = gaps; this.keys = rows.map(m => m.key);
    this.keepPlace(was, cx);
    let pendingCount = 0;
    for (let i = bottom; i < rows.length; i++) {
      if (!(hKeys[i] in this.heights)) pendingCount++;
      if (waitsFor(rows[i])) pendingCount++;
    }
    this.pendingCount = pendingCount;
    const sig = `${rows.length}:${sizes.reduce((a, b) => a + b, 0)}`;
    if (sig !== this.sig) this.movedAt = now;
    this.sig = sig;
    beforeScroll?.();
    if (this.needsScroll && this.following && this.pendingCount === 0 && rows.length) {
      this.scroll.scroll_to_bottom();
      this.needsScroll = false; this.settledSig = this.sig;
      this.settling = false;
      this.movedAt = now;
    }
    this.rowCount = rows.length + 1;
    const mark = this.markAt === null ? null : markedAt(this.sizes, this.markAt, this.viewHeight());
    if (mark) { this.scroll.scroll_to_item(mark.row + 1, "center"); this.markAt = null; }
    const drawn = mark?.sizes ?? this.sizes;
    /** The row drawn at `i`, null at the marker and what follows it of the row it cuts. */
    const rowAt = i => !mark || i <= mark.row ? i : i <= mark.row + 2 ? null : i - 2;
    const keyAt = i => rowAt(i) === null ? `mark-${i - mark.row}` : rows[rowAt(i)]?.key ?? "end-of-chat";
    const body = v_flex().relative().flex_1().min_h(0).when(this.settling, el => el.opacity(0))
      .on_size_change(size => { this.listH = designPx(size.height, zoom); })
      .on_mouse_move(e => { this.pointerX = designPx(e.local_position.x, zoom); this.pointerY = designPx(e.local_position.y, zoom); })
      .on_scroll_wheel((_e, cx) => { this.movedAt = Date.now(); onScroll?.(cx); })
      .child(v_virtual_list("herdr-chat-messages", drawn.length, drawn, keyAt, range => {
        this.visibleStart = rowAt(range.start) ?? mark.row; this.visibleEnd = (rowAt(range.end - 1) ?? mark.row) + 1;
        this.laidOut = Date.now();
        const out = [];
        for (let at = range.start; at < range.end; at++) {
          const i = rowAt(at);
          out.push(i === null ? div() : i < rows.length
            ? h_flex().w_full().justify_center().px(pad).pt(gapBefore(rows[i])).child(div().w_full().max_w(COLUMN).child(row(rows[i], false)))
            : div().w_full().h(TAIL));
        }
        return out;
      }).track_scroll(this.scroll).on_item_click(onItemClick).size_full())
      .when(this.above, el => el.child(fade(t.background)))
      .when(!this.following && !this.needsScroll && canJump, el => el.child(h_flex().absolute().bottom(12).left(0).right(0).justify_center()
        .child(div().id("jump-bottom").size(34).flex().items_center().justify_center().rounded(17).cursor_pointer()
          .bg(t.popover ?? t.surface).border_1().border_color(t.border).shadow_md().text_color(t.foreground)
          .hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { this.follow(); cx.notify(); })
          .child(svg(`${ICONS}/chevron-down.svg`).size(16)))));
    const measure = pending.length === 0 ? null : v_flex().id("herdr-chat-measure").absolute().top(0).left(-20000).w(inner)
      .children(pending.map(({ m, k, slot }) => div().id(`measure-${k}`).w(inner).flex_none()
        .on_size_change((size, cx) => {
          const height = designHeight(size, inner);
          if (Math.abs((this.heights[k] ?? -1) - height) > 0.5) {
            const measured = Date.now();
            this.recordHeight(k, m.key, height, measured, slot);
            if (this.following) this.follow();
            cx.notify();
            this.scheduleSettle(cx, measured);
          }
        })
        .child(row(m, true))));
    return { body, measure };
  }
}
