import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Popup, ScrollHandle, VirtualListScrollHandle, v_virtual_list, Textarea, TextareaState } from "gpui-base";
import { machines, agents, terminals, panes, focused, spaces, run, shared, setShared, setAgentOrder, nextCommand, openOverlay, closeOverlay, props, layout, hc, notify, home, exec, pickFolder, knownAgents, appHome, settings, checking } from "herdr";
import { theme } from "./desktop-theme.js";
import { readFile } from "fs/promises";
import { fadeEdges, fadesChanged } from "./scroll.js";

import { machineMetrics } from "./machine-metrics.js";
import { ageChangesAt, bookRedraw, catchUpRedraw, nextDayAt, soonest, statsStaleAt, STATS_FRESH_MS } from "./redraw.js";
import { refreshContext } from "./context.js";
import { machineDetails } from "./details.js";
import { osOf } from "./os.js";
import { look, changedHosts, machinesChanged } from "./turns.js";
import { agentFolder, sessionOf } from "./sessions.js";
import { lead, lookups } from "./lookups.js";
import { keep, pastLinker, rowTerms, setKey } from "./past-cache.js";
import { PAST_STORE, LINKS_STORE, PAST_PER_MACHINE, PAST_HARNESSES, pastKey, openKey, listProgram, parseListing, listingChanged, keepListing, sinceFor, pastCount, pastListRows, displayTitle, filterPastRows, noteLinks, matchLinks, dayGroups, resumeArgv } from "./past-sessions.js";
import { base64Utf8, python } from "./python.js";
import { family, stepIn, parentIn, readable } from "./sub-agents.js";
import { unspacedAgents } from "./adopt.js";
import { FOLDED_AGENTS, foldedMembers, showFoldedAgents } from "./folded-agents.js";
import { menuItems, actionOf, machineMenuItems, machineActionOf, homeTerminal } from "./agent-menu.js";
import { buildAgentSearchItems, filterAgentSearch } from "./agent-search.js";
import { moveTo as moveOrder, sortByOrder, toTop as orderToTop, track as trackOrder } from "./agent-order.js";
import { showHome, showWork, CHAT_KEYS, atHome } from "./open-home.js";
import { KEPT_FOLDERS, LAST_AGENT, agentRef, folderChoices, openFolders, remember, sameAgentRef, startCommand } from "./home-plan.js";
import { find, narrow } from "./layout.js";
import { namedSession, namedSub } from "./named.js";
import { folderName } from "./paths.js";
import { alertColors, calmColor, rangeColor, brandIcons, isOpenCodeIcon, monochrome, overlay } from "./tones.js";
import { themeArt, readThemeArt } from "./theme-art.js";
import { age, uptime } from "./time.js";
import { orb, orbsOn, workState } from "./orbs.js";
import { ring } from "./working.js";
import { collectUsage, dayKey, readMachineUsage, usageDays, usageDue, usagePlace } from "./token-usage.js";
import { ACTIVITY_DAYS, activityWeeks, keepActivity, weeksThatFit } from "./activity.js";
import { GAP, SQUARE, activityChart } from "./activity-chart.js";
import { usageDetails, usageRailMark, usageStrip } from "./usage-card.js";
import { contextText, healthBars, healthFill } from "./context-bar.js";

/** How far the work area's window sits from the sidebar (the layout's padding there), where the details cards line up. */
const WORK_INSET = 12;

/** The title colour of an agent or sub-agent at work, in Monochrome. */
const WHITE = "#ffffff";

/** The shared state key holding each remote machine's home folder, learnt once, for its menu's New terminal. */
const MACHINE_HOMES = "harness.machine.homes";

/**
 * The shared state key the agent menu stamps when it pins or unpins an agent in localStorage `pins`, which the list
 * reads, so the list draws again then.
 */
const PINS_CHANGED = "agents.pins-changed";

const localMachineLabel = () => shared("machine.local-label") ?? "This computer";
const statsFor = (machine, t) => machineMetrics(machine, false, t);
const classic = () => ["classic", "contained"].includes(shared("harness.sidebar"));
/** Hex color a laid over b at share (0 to 1), as one solid color (core's overlay). */
const mix = overlay;
/** The tree lines' colour of the last theme asked, as every row asks again for the same one. */
let treeColorOf = { dim: null, surface: null, color: null };
const treeColor = t => {
  if (treeColorOf.dim !== t.dim || treeColorOf.surface !== t.surface) treeColorOf = { dim: t.dim, surface: t.surface, color: mix(t.dim, t.surface, 0.4) };
  return treeColorOf.color;
};
/**
 * A tree's lines in a row at x px, starting from px above it: on down past the row, and an elbow reach px into it
 * elbowAt px down.
 */
const treeLines = (t, x, elbowAt, down, elbow, from = 0, reach = 9) => {
  const color = treeColor(t);
  return [
    ...(down ? [div().absolute().left(x).top(from).bottom(0).w(1).bg(color)] : []),
    ...(elbow ? [div().absolute().left(x).top(from).w(reach).h(elbowAt - from).overflow_hidden()
      .child(div().absolute().left(0).bottom(0).w(2 * reach).h(Math.max(elbowAt - from, 2 * reach)).border_l(1).border_b(1).border_color(color).rounded_bl(reach))] : []),
  ];
};
/**
 * One of a machine's agents or terminals, its rows hung from the machine's icon, 19 px in: the line at 18 and its
 * elbow reaching the row at 28.
 */
const underMachine = (t, rows, last, elbowAt) => {
  return rows.map((r, i) => ({
    ...r,
    element: v_flex().relative().w_full().flex_none().pl(28).child(r.element)
      .children(treeLines(t, 18, elbowAt, !last, i === 0, 0, 10)),
  }));
};

/**
 * The context window as harns's Settings chose: filling with what's used, coloured along the theme's range (tones.js),
 * or as the health bar draining to what's left (`healthFill`, shared with the chat's meter). Its track is the tree lines'
 * gray, a step above a selected or hovered card, so it stays visible on either.
 */
function contextBar(t, used, width, height = 3) {
  const { share, color } = healthFill(t, used) ?? { share: used, color: rangeColor(t, used / 100) };
  return div().w(width).h(height).flex_none().rounded_full().bg(treeColor(t))
    .when(share > 0, el => el.child(div().h_full().rounded_full().w(Math.max(2, Math.round(width * share / 100))).bg(color)));
}

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
/** A sub-agent without a pane isn't in agents(): its raw word, error counting as blocked. */
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

/** How long something has been so: "<1m", "5m", "3h", "2d" (core's age). */
const duration = age;

/** The agent's icon from the app's program table: a one-color glyph or a picture, in theme `t` (the one drawn). */
function icon(p, size, color, t = theme()) {
  if (!p?.icon) return null;
  return p.icon.endsWith('.svg') && !brandIcons(t, p)
    ? svg(p.icon).size(size).flex_none().text_color(!t.omarchyColors && !monochrome(t) && isOpenCodeIcon(p.icon) ? t.foreground : color)
    : image(p.icon).w(size).h(size).flex_none();
}

const HALO = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/**
 * A program's logo set on the bot: a one-color glyph sits on a halo of itself in the row's color (copies nudged 1 px
 * every way), which hides the bot behind it and fills the glyph's small gaps, shaped like the logo; a picture, which
 * can't be recolored, sits on a disc of that color. Its box is the logo plus 1 px all round.
 */
function badgeOf(t, p, size, color, ring) {
  if (!p?.icon) return null;
  if (!p.icon.endsWith('.svg') || brandIcons(t, p)) return div().p(1).rounded_full().bg(ring).child(image(p.icon).w(size).h(size).flex_none());
  return haloed(p.icon, size, !t.omarchyColors && !monochrome(t) && isOpenCodeIcon(p.icon) ? t.foreground : color, ring);
}

/** A one-color glyph on a halo of itself in the row's color: copies nudged 1 px every way, under it. */
function haloed(src, size, color, ring) {
  const glyph = (dx, dy, c) => svg(src).size(size).flex_none().text_color(c).absolute().left(1 + dx).top(1 + dy);
  return div().relative().size(size + 2).flex_none()
    .children(HALO.map(([dx, dy]) => glyph(dx, dy, ring)))
    .child(glyph(0, 0, color));
}

/**
 * The agent icon: the theme's own glyph for agents or sub-agents where it has one (theme-art.js), else the
 * bot pair. The program's icon sits small at its bottom right on a halo of
 * the row's color (badgeOf). An orb takes the bot's place in Monochrome.
 */
function agentPic(t, p, size, color, ring, sub = false, tint = null, corner = null, orb = null) {
  const glyph = path => svg(path).size(size).flex_none().text_color(color);
  const bot = themeArt(t, sub ? "sub" : "agent", ".svg", size, glyph,
    () => glyph(`mods/machine-sidebar/icons/${sub ? "bot-small" : "bot"}.svg`));
  const badge = badgeOf(t, p, Math.round(size * 0.65), t.omarchyColors ? color : tint ?? color, ring);
  const mark = corner === "ask" ? ["mods/machine-sidebar/icons/question.svg", t.blocked]
    : corner === "done" ? ["mods/machine-sidebar/icons/circle-check.svg", alertColors(t).done] : null;
  const cornerMark = () => haloed(mark[0], Math.round(size * 0.6), mark[1], ring).absolute().right(-5).top(-3);
  if (orb) return div().relative().size(size).mr(2).flex_none()
    .child(div().absolute().left((size - 20) / 2).top((size - 20) / 2).child(orb))
    .when(Boolean(badge), el => el.child(badge.absolute().right(-5).bottom(-4)))
    .when(Boolean(mark), el => el.child(cornerMark()));
  return div().relative().size(size).flex_none().child(bot)
    .when(Boolean(badge), el => el.child(badge.absolute().right(-5).bottom(-4)))
    .when(Boolean(mark), el => el.child(cornerMark()));
}

const READ_AFTER = [1000, 4000];

/**
 * Each terminals() list's live terminals by the terminal that started them, in its order, worked out once per list:
 * the list draws every agent's sub-agents from it.
 */
const liveKids = new WeakMap();
function kidsIn(all) {
  if (!liveKids.has(all)) {
    const by = new Map();
    for (const k of all) {
      if (k.state !== "live" || k.parent == null) continue;
      if (!by.has(k.parent)) by.set(k.parent, []);
      by.get(k.parent).push(k);
    }
    liveKids.set(all, by);
  }
  return liveKids.get(all);
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.loginBar) return;
    if (props()?.agentMenu || props()?.machineMenu) return;
    if (props()?.agentMessage) { this.initMessage(); return; }
    if (props()?.agentSearch) { this.initSearch(cx); return; }
    readThemeArt(cx);
    this.folded = new Set();
    this.past = { open: false, read: 0, busy: new Set(), unfolded: new Set() };
    try { this.pastLinks = JSON.parse(localStorage.getItem(LINKS_STORE) ?? "{}"); } catch { this.pastLinks = {}; }
    try { this.pastKept = JSON.parse(localStorage.getItem(PAST_STORE) ?? "{}"); } catch { this.pastKept = {}; }
    this.pastQuery = TextareaState.new({ placeholder: "Search past sessions", rows: 1 });
    this.pastQuery.on("change", (_e, cx) => {
      this.pastScrollHandle.scroll_to_item(0);
      this.scheduleRefade(cx, true);
      cx.notify();
    });
    this.hosts = {};
    this.retrying = {};
    this.refreshHosts(cx);
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    this.order = JSON.parse(localStorage.getItem("order") ?? "[]");
    try { this.activity = JSON.parse(localStorage.getItem("activity") ?? "null"); } catch { this.activity = null; }
    this.drag = null; this.drop = null;
    this.machineOrder = JSON.parse(localStorage.getItem("machines.order") ?? "[]");
    this.mdrag = null; this.mdrop = null;
    this.selectedAddress = null;
    this.faded = [false, false];
    this.refadeTimer = null;
    this.pastFaded = [false, false];
    this.pastRefadeTimer = null;
    this.pastTotalH = 0;
    this.pastVisible = [0, 20];
    this.pastListW = 0;
    this.pastPointerX = 0;
    try { this.osIcons = JSON.parse(localStorage.getItem("os") ?? "{}"); } catch { this.osIcons = {}; }
    this.osAsked = {};
    this.osConfirmed = new Set();
    this.adopted = new Set();
    this.scrollHandle = ScrollHandle.new();
    this.pastScrollHandle = VirtualListScrollHandle.new();
    cx.timer.every(1000, (cx) => {
      this.noticeOs(cx);
      this.noticeTurns(cx);
      this.adoptUnspaced();
      if (this.detailsWanted && Date.now() < this.detailsWanted.until) this.readDetails(this.detailsWanted.name, cx);
      this.readUsage(cx);
      const caught = catchUpRedraw(this, cx);
      if (this.notePastLinks() && !caught) cx.notify();
      const live = new Set(agents().map(a => a.address)), gone = [...(this.past.live ?? [])].some(a => !live.has(a));
      this.past.live = live;
      if (this.past.open && (gone || Date.now() - this.past.read > 30000)) this.readPast(cx);
    });
    this.noticeTurns(cx);
    this.adoptUnspaced();
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "next-machine") this.jumpMachine(1);
        else if (c === "prev-machine") this.jumpMachine(-1);
        else if (c === "next-sub-agent") this.stepSub(1);
        else if (c === "prev-sub-agent") this.stepSub(-1);
        else if (c === "toggle-past") (this.past.open ? this.closePast(cx) : this.openPast(cx));
        else if (c === "search-agents") openOverlay({ mod: "machine-sidebar", kind: "dialog", key: "agent-search", width: 540, height: 420, props: { agentSearch: true } });
      }
    });
  }

  /**
   * Labels live top-level coding agent terminals that have no Herdr pane and no `herdr.space` label (e.g. started
   * with `hc run --no-parent`) so Herdr adopts them into a space on their machine without stealing focus.
   */
  adoptUnspaced() {
    if (checking()) return;
    for (const item of unspacedAgents(terminals(), agents(), spaces(), panes(), machines())) {
      if (this.adopted.has(item.key)) continue;
      this.adopted.add(item.key);
      hc(["label", item.address, `herdr.space=${item.space}`]).then((r) => {
        if (r?.code !== 0) this.adopted.delete(item.key);
      }, () => {
        this.adopted.delete(item.key);
      });
    }
  }

  /**
   * Reads every connected machine's token usage into shared `usage.tokens` when it's due (see `usageDue`), one reading
   * at a time. The value last read or written (`usageSeen`) answers first, so the large shared value is read only once
   * that one is due: a reading only ever moves `at` on and keeps every ready machine, so one it says isn't due isn't.
   */
  readUsage(cx) {
    if (this.usageBusy) return;
    const list = machines();
    if (this.usageSeen && !usageDue(this.usageSeen, list)) return;
    const state = this.usageSeen = shared("usage.tokens");
    if (!usageDue(state, list)) return;
    this.usageBusy = true;
    cx.spawn(async cx => {
      try { setShared("usage.tokens", this.usageSeen = await collectUsage(list, host => readMachineUsage(exec, host, ACTIVITY_DAYS), state)); }
      finally { this.usageBusy = false; cx.notify(); }
    });
  }

  /**
   * Usage at the bottom of the sidebar: open, the Strip (today's tokens over two weeks of columns) when harns's settings
   * put it here; on the rail, always, as five small columns over today's tokens, since the rail's footer has no room.
   * Resting on either hangs the two-week card right against the sidebar, as a machine's band does.
   */
  usageRow(t, collapsed, state = shared("usage.tokens")) {
    const key = "usage";
    this.wake?.push(nextDayAt(Date.now()));
    const days = (this.usageMemo = usageDays(state, this.usageMemo)).days;
    return div().id("usage-trig").relative().w_full().flex_none().pt(4).pb(6)
      .when(collapsed, el => el.flex().justify_center())
      .when(!collapsed, el => el.px(8))
      .on_hover((on, cx) => { if (on) this.detailsEnter(key, cx); else { if (this.muted === key) this.muted = null; this.detailsLeave(key, cx); } })
      .child((collapsed ? usageRailMark : usageStrip)(t, days, { icon: "mods/machine-sidebar/icons/coins.svg" }))
      .child(this.hang(key, () => usageDetails(t, days, { icon: "mods/machine-sidebar/icons/coins.svg", errors: state?.errors }), 0));
  }

  /**
   * Keeps every machine's tokens per day with keepActivity in this mod's storage when a usage reading lands, so the days
   * outlast the logs they were read from, and shares them as `usage.activity` for the stats panel; whether or not the
   * sidebar shows its chart. `state` is shared `usage.tokens`, as the render read it.
   */
  keepActivityDays(state = shared("usage.tokens")) {
    if (state?.at === this.activityAt) return;
    this.activityAt = state?.at;
    const kept = keepActivity(this.activity, state?.hours);
    if (kept !== this.activity) { this.activity = kept; localStorage.setItem("activity", JSON.stringify(kept)); }
    if (kept && JSON.stringify(shared("usage.activity")) !== JSON.stringify(kept)) setShared("usage.activity", kept);
    this.activityShown = null;
  }

  /**
   * The activity chart (activityChart) under the list, from the days keepActivityDays keeps: as many weeks as fit the
   * sidebar's width inside its 16 px sides. Worked out again only when a reading lands, the day turns or the sidebar's
   * width changes.
   */
  activityRow(t) {
    this.wake?.push(nextDayAt(Date.now()));
    const today = dayKey(Date.now());
    const root = layout();
    const width = (find(root, "sidebar")?.size?.px ?? 340) - (find(root, "sidebar-divider")?.size?.px ?? 0) - 32;
    const count = weeksThatFit(width, SQUARE, GAP);
    if (this.activityShown?.today !== today || this.activityShown.count !== count) {
      this.activityShown = { today, count, ...activityWeeks(this.activity, count) };
    }
    return div().w_full().flex_none().px(16).pt(8).pb(2).child(activityChart(t, this.activityShown));
  }

  /**
   * Shows the top agent of the next machine (dir 1) or the previous one (-1) that has agents, in the list's order,
   * from the machine of the agent or terminal in front; past the last it comes round to the first.
   */
  jumpMachine(dir) {
    const listed = this.machineTops ?? [];
    if (!listed.length) return;
    const f = focused(), list = agents();
    const shown = f?.terminal ?? f?.agent ?? list.find(a => a.tab === f?.tab && a.space === f?.space)?.address
      ?? list.find(a => a.focused)?.address ?? "";
    const here = shown.includes("/") ? shown.split("/")[0] : "";
    const at = listed.findIndex(m => m.machine === here);
    const next = at < 0 ? (dir > 0 ? 0 : listed.length - 1) : (at + dir + listed.length) % listed.length;
    if (next !== at) run("agent.focus", { terminal: listed[next].top });
  }

  /**
   * Asks each machine that answers what it runs, once a run (the icon kept from the last run shows until it answers);
   * one that couldn't say is asked again a minute later.
   */
  noticeOs(cx) {
    for (const m of machines()) {
      const key = m.name ?? "";
      if (this.osConfirmed.has(key) || Date.now() - (this.osAsked[key] ?? 0) < 60000 || (m.name && m.layout !== "ready")) continue;
      this.osAsked[key] = Date.now();
      cx.spawn(async (cx) => {
        const os = await osOf(m.name ?? null);
        if (!os) return;
        this.osConfirmed.add(key);
        if (this.osIcons[key] === os) return;
        this.osIcons[key] = os;
        try { localStorage.setItem("os", JSON.stringify(this.osIcons)); } catch {}
        cx.notify();
      });
    }
  }

  /** Its system's icon once known, else a drive (another machine) or a screen (this computer). */
  machineIcon(machine) {
    const os = this.osIcons?.[machine?.name ?? ""];
    return os ? `mods/machine-sidebar/os/${os}.svg` : `mods/machine-sidebar/icons/${machine?.name ? "hard-drive" : "monitor"}.svg`;
  }

  /**
   * A machine's band in Tree, with the start of its agents' line: from its icon (under the disc) down through the band
   * and its 2 px margin to the first agent's elbow. Drawn before the band, so the band's hover covers it there.
   */
  treeTop(t, g, collapsed, band, showFolded = true, activeAgent = null) {
    const folded = this.folded.has(g.id);
    const hangs = !collapsed && (folded ? foldedMembers(g.members, activeAgent, showFolded).length > 0 : (g.members.length > 0 || this.plainTerminals(g.machine).length > 0));
    return div().relative().w_full().flex_none().pb(2)
      .when(hangs, el => el.child(div().absolute().left(18).top(19).bottom(0).w(1).bg(treeColor(t))))
      .child(band);
  }

  /**
   * The icon a machine's header shows, open or on the rail: in Classic its system's, in Tree a server or this laptop.
   */
  headerIcon(machine) {
    return this.isClassic() ? this.machineIcon(machine) : `mods/machine-sidebar/icons/${machine?.name ? "server" : "laptop"}.svg`;
  }

  /**
   * Once a second: reads the context of machines where a turn ended, an agent came or went, or that came online, and
   * of every machine when agent-chat shared a new reading (`herdr-chat.context`).
   */
  noticeTurns(cx) {
    const chatContext = JSON.stringify(shared("herdr-chat.context") ?? {});
    if (chatContext !== this.chatContext) { this.chatContext = chatContext; refreshContext(this, cx, undefined, { footers: false }); }
    const now = look(agents(), machines());
    const first = !this.seen;
    if (!first && machinesChanged(this.seen, now)) this.refreshHosts(cx);
    this.due ??= [];
    for (const host of changedHosts(this.seen, now)) {
      if (first) refreshContext(this, cx, host);
      else for (const ms of READ_AFTER) this.due.push({ host, at: Date.now() + ms });
    }
    this.seen = now;
    const ready = this.due.filter(d => d.at <= Date.now());
    this.due = this.due.filter(d => d.at > Date.now());
    for (const host of new Set(ready.map(d => d.host))) refreshContext(this, cx, host);
  }

  /**
   * Stamps agents whose state changed; one that finished or started needing you, or is new, goes to the top of the
   * order.
   */
  track(list, now) {
    const next = trackOrder(this.order, this.changed, list.map((a) => ({ key: a.address, status: a.status })), now);
    if (next.orderChanged) { this.order = next.order; localStorage.setItem("order", JSON.stringify(this.order)); }
    if (next.changedDirty) { this.changed = next.changed; localStorage.setItem("changed", JSON.stringify(this.changed)); }
  }

  /** Reads a hovered machine's details now (if over 3 s old) and keeps them fresh for a while. */
  wantDetails(name, cx) {
    this.detailsWanted = { name, until: Date.now() + 30000 };
    this.readDetails(name, cx);
  }

  /**
   * Reads a machine's details (machineDetails) when the last reading is over 3 s old, and draws the card again when
   * what it says changed.
   */
  readDetails(name, cx) {
    const key = name ?? "@local";
    this.details ??= {};
    if (this.detailsBusy?.[key] || Date.now() - (this.details[key]?.at ?? 0) < 3000) return;
    (this.detailsBusy ??= {})[key] = true;
    cx.spawn(async cx => {
      const before = this.details[key];
      try { this.details[key] = { ...(await machineDetails(name)), at: Date.now() }; }
      finally {
        this.detailsBusy[key] = false;
        const said = d => (d ? JSON.stringify({ ...d, at: null }) : null);
        if (said(before) !== said(this.details[key])) cx.notify();
      }
    });
  }

  detailsEnter(key, cx) {
    const OPEN_AFTER = 900, LIVE = 400;
    this.hot = key;
    if (this.muted === key) return;
    this.detailsTimer?.cancel();
    if (this.detailsKey || Date.now() - (this.detailsClosed ?? 0) < LIVE) { this.detailsKey = key; cx.notify(); return; }
    this.detailsTimer = cx.timer.after(OPEN_AFTER, cx => { if (this.hot === key && !this.drag?.moved && !this.mdrag?.moved) { this.detailsKey = key; cx.notify(); } });
  }

  /** Closes a little after the pointer has left both the row and its card. */
  detailsLeave(key, cx) {
    if (this.hot === key) this.hot = null;
    cx.timer.after(150, cx => {
      if (this.detailsKey !== key || this.hot === key || this.overCard === key) return;
      this.detailsKey = null; this.detailsClosed = Date.now(); cx.notify();
    });
  }

  /**
   * The card, hung from the row's top-right corner (the row must be relative), while it's the one up: `edge` px
   * further (the row's distance from the sidebar's edge) and then WORK_INSET, so the card lines up with the work
   * area's window beside the sidebar. `card` makes it, called only then: every row hangs one, and at most one is up.
   */
  hang(key, card, edge = 8) {
    return Popup.new(`details-${key}`, div()).absolute().top(-1).right(-1).size(1)
      .when(this.detailsKey === key && !this.drag?.moved && !this.mdrag?.moved, pop => pop.content(div().id(`details-hover-${key}`).pl(edge + WORK_INSET)
        .on_hover((on, cx) => { if (on) this.overCard = key; else { if (this.overCard === key) this.overCard = null; this.detailsLeave(key, cx); } })
        .child(card())));
  }

  /**
   * A machine's band (its header, and in Classic its rings); resting on it shows its details beside the sidebar, level
   * with it.
   */
  machineCard(t, machine, trigger, edge = 8) {
    const key = `m:${machine.name ?? "@local"}`;
    return div().id(`mtrig-${key}`).relative().w_full()
      .on_hover((on, cx) => {
        if (on) { this.wantDetails(machine.name, cx); this.detailsEnter(key, cx); }
        else { if (this.muted === key) this.muted = null; this.detailsLeave(key, cx); }
      })
      .when(machine.layout === "ready", el => el.on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.detailsTimer?.cancel();
        this.muted = key;
        this.detailsKey = null;
        cx.notify();
        this.learnHome(machine.name ?? null, cx);
        openOverlay({ mod: "machine-sidebar", kind: "popup", at: "pointer", width: 250, height: this.machineMenuHeight(machine.name ?? null),
          props: { machineMenu: machine.name ?? "@local" } });
      }))
      .child(trigger)
      .child(this.hang(key, () => this.detailsCard(t, machine), edge));
  }

  /**
   * A grid: each section a title (icon, name), then rows of label | bar | value in fixed columns, so every bar and
   * value lines up.
   */
  detailsCard(t, machine) {
    const key = machine.name ?? "@local";
    const d = this.details?.[key];
    const s = (shared("machine.stats") ?? {})[key];
    const fresh = s && !s.error && Date.now() - s.at <= STATS_FRESH_MS;
    this.wake?.push(statsStaleAt(s));
    const GB = 1024 ** 3;
    const gb = b => b == null ? "?" : (b / GB >= 100 ? Math.round(b / GB) : (b / GB).toFixed(1));
    const ok = v => Number.isFinite(v);
    const { warn: WARN, crit: CRIT } = alertColors(t), CALM = calmColor(t);
    const level = (v, warn, crit) => v >= crit ? CRIT : v >= warn ? WARN : CALM;
    const BAR = 148, LABEL = 44, VALUE = 90;
    const row = (label, fill, color, value) => h_flex().w_full().pl(18).gap(8).items_center().h(18)
      .child(div().w(LABEL).flex_none().text_size(11).text_color(t.dim).child(label))
      .child(div().w(BAR).h(4).flex_none().rounded_full().bg(t.border)
        .child(div().h_full().rounded_full().w(ok(fill) ? Math.max(2, Math.round(BAR * Math.max(0, Math.min(100, fill)) / 100)) : 0).bg(color)))
      .child(h_flex().w(VALUE).flex_none().justify_end().text_size(11).text_color(color === CALM ? t.muted : color).child(value));
    const pct = v => ok(v) ? `${Math.round(v)}%` : "\u2013";
    const usage = (label, v, size) => row(label, v, ok(v) ? level(v, 80, 95) : t.dim, size ?? pct(v));
    const temp = c => ok(c) ? row("Temp", c, level(c, 70, 85), `${Math.round(c)}\u00b0C`) : null;
    const section = (icon, title, ...rows) => v_flex().w_full().gap(3)
      .child(h_flex().w_full().gap(6).items_center()
        .child(svg(`mods/machine-sidebar/stats/${icon}.svg`).size(12).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(title)))
      .children(rows.filter(Boolean));
    const note = text => div().pl(18).text_size(11).text_color(t.dim).truncate().child(text);
    const up = uptime;
    const card = v_flex().w(340).p(12).gap(10).rounded(10).border_1().border_color(t.border).bg(t.surface).text_size(12).shadow_md()
      .child(h_flex().gap(10).items_center()
        .child(svg(this.machineIcon(machine)).size(26).flex_none().text_color(t.muted))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(machine.name || localMachineLabel()))
          .when(Boolean(d && !d.error), el => el.child(div().text_size(11).text_color(t.dim).truncate().child([d.os, up(d.uptime)].filter(Boolean).join(" \u00b7 "))))));
    if (!d) return card.child(div().text_color(t.dim).child("Reading details\u2026"));
    if (d.error) return card.child(div().text_color(t.dim).child(d.error));
    const used = d.memory.total && d.memory.available != null ? d.memory.total - d.memory.available : null;
    const memPct = fresh && ok(s.memory) ? s.memory : used != null ? 100 * used / d.memory.total : null;
    const memUsed = used ?? (ok(memPct) && d.memory.total ? d.memory.total * memPct / 100 : null);
    return card
      .child(section("cpu", d.cpu.model || "CPU",
        usage("Load", fresh ? s.cpu : null),
        temp(d.cpu.temp),
        note([d.cpu.cores && `${d.cpu.cores} cores`, d.cpu.threads && `${d.cpu.threads} threads`, d.load && `load ${d.load.map(x => x?.toFixed(2)).join(" ")}`].filter(Boolean).join(" \u00b7 "))))
      .child(section("ram", "Memory", usage("Used", memPct, `${gb(memUsed)} / ${gb(d.memory.total)} GB`)))
      .children(d.gpus.filter(g => g.load != null || g.temp != null || g.memTotal).map(g => section("gpu", g.name,
        ok(g.load) ? usage("Load", g.load) : null,
        g.memTotal ? usage("VRAM", 100 * g.memUsed / g.memTotal, `${gb(g.memUsed)} / ${gb(g.memTotal)} GB`) : null,
        temp(g.temp),
        ok(g.power) ? row("Power", g.powerLimit ? 100 * g.power / g.powerLimit : null, g.powerLimit ? level(100 * g.power / g.powerLimit, 85, 98) : t.dim,
          g.powerLimit ? `${Math.round(g.power)} / ${Math.round(g.powerLimit)} W` : `${Math.round(g.power)} W`) : null)))
      .children(d.disks.map(k => section("usage", `Disk ${k.mount}`, usage("Used", 100 * (k.total - k.free) / k.total, `${gb(k.total - k.free)} / ${gb(k.total)} GB`))))
      .when(Boolean(d.board), el => el.child(section("board", "Board", note(d.board))));
  }

  /**
   * Status and for how long, its turn, where it runs (machine, space and tab, folder, branch), context used, and its
   * sub-agents.
   */
  agentDetails(t, a, all, name, lists) {
    const now = Date.now();
    const term = all.find(x => x.address === a.address);
    const since = term?.status_ms ?? this.since(a);
    if (since) this.wake?.push(ageChangesAt(since, now));
    const word = { working: "Working", blocked: "Needs you", done: "Finished \u00b7 not yet seen", idle: "Idle" };
    const color = { working: t.working, blocked: t.blocked, done: alertColors(t).done }[a.status] ?? t.muted;
    const machine = a.address.includes("/") ? a.address.split("/")[0] : localMachineLabel();
    const folder = agentFolder(a, lists.lead(lists.tab(a)), all, this.look?.paths);
    const branch = lists.branch(a);
    const context = (this.look?.contexts ?? shared("agents.context") ?? {})[a.address];
    const used = Number.isFinite(context?.percent) ? Math.max(0, Math.min(100, context.percent)) : null;
    const LABEL = 64;
    const row = (label, value) => h_flex().w_full().gap(8).items_start()
      .child(div().w(LABEL).flex_none().text_size(11).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(value));
    const kids = this.tree(all, a.address);
    return v_flex().w(340).p(12).gap(8).rounded(10).border_1().border_color(t.border).bg(t.surface).text_size(12).shadow_md()
      .child(h_flex().w_full().gap(10).items_center()
        .child(icon(a.program, 26, t.muted, t) ?? svg("mods/machine-sidebar/icons/bot.svg").size(26).flex_none().text_color(t.muted))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(13.5).font_semibold().text_color(t.foreground).whitespace_normal().child(name || a.program?.name || a.address))
          .child(div().text_size(11).text_color(t.dim).truncate().child([a.program?.name, machine].filter(Boolean).join(" \u00b7 ")))))
      .child(row("Status", h_flex().gap(6).items_center()
        .child(div().text_color(color).child(word[a.status] ?? a.status))
        .when(Boolean(since), el => el.child(div().text_color(t.dim).child(`\u00b7 ${duration(now - since)}`)))
        .when(Number.isFinite(term?.turn), el => el.child(div().text_color(t.dim).child(`\u00b7 turn ${term.turn}`)))))
      .child(row("Space", [a.space_name, a.tab_name || (Number.isFinite(a.tab_index) ? `tab ${a.tab_index + 1}` : "")].filter(Boolean).join(" / ")))
      .when(Boolean(folder), el => el.child(row("Folder", folder)))
      .when(Boolean(branch), el => el.child(row("Branch", branch)))
      .child(row("Context", used == null ? "No reading yet" : h_flex().gap(8).items_center()
        .child(contextBar(t, used, 148, 4))
        .child(div().text_size(11).child(contextText(used)))))
      .when(kids.length > 0, el => el.child(v_flex().w_full().gap(4).pt(2)
        .child(div().text_size(11).text_color(t.dim).child(`Sub-agents \u00b7 ${kids.length}`))
        .children(kids.map(({ t: k, lines }) => {
          const st = kidStatus(k, this.listed);
          if (k.status_ms) this.wake?.push(ageChangesAt(k.status_ms, now));
          return h_flex().w_full().gap(6).items_center().pl(Math.max(0, lines.length - 1) * 12)
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(namedSub(k) || k.address))
            .child(div().flex_none().text_size(11).text_color({ working: t.working, blocked: t.blocked }[st] ?? t.dim)
              .child([word[st] ?? st, k.status_ms ? duration(now - k.status_ms) : ""].filter(Boolean).join(" \u00b7 ")));
        }))));
  }

  /** The rail band's CPU reading: its ring alone, centred under the machine's icon, in the open rings row's 22 px. */
  railCpu(t, machine) {
    const sample = (shared("machine.stats") ?? {})[machine ?? "@local"];
    const value = sample && !sample.error && Date.now() - sample.at <= STATS_FRESH_MS && Number.isFinite(sample.cpu) ? sample.cpu : null;
    this.wake?.push(statsStaleAt(sample));
    const name = machine ?? localMachineLabel();
    return h_flex().h(22).flex_none().items_center().justify_center()
      .child(div().id(`rail-cpu-${machine ?? "local"}`).tooltip(`${name} · CPU: ${value == null ? "unavailable" : `${Math.round(value)}%`}`)
        .child(svg(`mods/machine-sidebar/stats/rings/ring-${value == null ? 0 : Math.max(0, Math.min(100, Math.round(value)))}.svg`).size(12).flex_none()
          .text_color(value == null ? t.dim : t.accent)));
  }

  toTop(address) {
    const next = orderToTop(this.order, address);
    if (next === this.order) return;
    this.order = next;
    localStorage.setItem("order", JSON.stringify(this.order));
  }

  /** A dragged agent, put before (or after) another on the same machine. */
  moveTo(address, target, after) {
    const machineOf = (x) => (x.includes("/") ? x.split("/")[0] : "");
    const next = moveOrder(this.order, address, target, after, machineOf);
    if (next === this.order) return;
    this.order = next;
    localStorage.setItem("order", JSON.stringify(this.order));
  }

  /** Machines in the order dragged to, the ones never dragged after them in Herdr's order. */
  sortMachines(list) {
    const at = name => { const i = this.machineOrder.indexOf(name ?? ""); return i < 0 ? Infinity : i; };
    return list.map((m, i) => [m, i]).sort(([a, i], [b, j]) => at(a.name) - at(b.name) || i - j).map(([m]) => m);
  }

  /** A dragged machine, put before (or after) another, and kept. */
  moveMachine(key, target, after) {
    if (key === target) return;
    const names = this.sortMachines(machines().filter(m => !m.temporary)).map(m => m.name ?? "");
    const rest = names.filter(x => x !== key);
    const at = rest.indexOf(target);
    if (at < 0) return;
    rest.splice(after ? at + 1 : at, 0, key);
    this.machineOrder = rest;
    localStorage.setItem("machines.order", JSON.stringify(rest));
  }

  /**
   * Draws the Classic machine box across individual scroll items, with a rule under the band and padding around its rows.
   */
  boxed(t, g, index, items) {
    if (!this.isClassic() || !g.machine) return items;
    const [band, ...rest] = items;
    const sides = () => v_flex().w_full().flex_none().border_l(1).border_r(1).border_color(t.border);
    return [
      ...(index > 0 ? [{ element: div().h(12).flex_none() }] : []),
      { element: sides().border_t(1).rounded_tl(10).rounded_tr(10).overflow_hidden().child(band.element)
        .when(!rest.length, el => el.border_b(1).rounded_bl(10).rounded_br(10)) },
      ...rest.map((row, i) => ({
        ...row,
        element: sides()
          .when(i === 0, el => el.child(div().h(1).flex_none().bg(t.border)))
          .when(i === rest.length - 1, el => el.border_b(1).rounded_bl(10).rounded_br(10).overflow_hidden())
          .child(v_flex().w_full().px(4).pt(i === 0 ? 4 : 0).pb(i === rest.length - 1 ? 4 : 0).child(row.element)),
      })),
    ];
  }

  setPins(pins) {
    this.pins = pins;
    localStorage.setItem("pins", JSON.stringify(pins));
  }

  /** Drops pins of agents that ended. */
  prunePins(all) {
    const machine = (addr) => (addr.includes("/") ? addr.split("/")[0] : "");
    const heard = new Set(all.map((k) => machine(k.address)));
    const live = new Set(all.filter((k) => k.state === "live").map((k) => k.address));
    const kept = this.pins.filter((p) => !heard.has(machine(p)) || live.has(p));
    if (kept.length !== this.pins.length) this.setPins(kept);
  }

  /**
   * Whether harns's Settings chose the Classic sidebar: as this render read it once (`this.look`, which holds what
   * every row of one render shares), else read now.
   */
  isClassic() {
    return this.look ? this.look.classic : classic();
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  /** Reads hc's machines (their login state), drawing the list again when that changed. */
  refreshHosts(cx) {
    cx.spawn(async cx => {
      const before = JSON.stringify(this.hosts);
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.hosts = Object.fromEntries((JSON.parse(r.stdout).machines ?? []).map(m => [m.name, m]));
      } catch {}
      if (JSON.stringify(this.hosts) !== before) cx.notify();
    });
  }

  /** Retry a machine that isn't connected. */
  retry(name, cx) {
    if (this.retrying[name]?.busy) return;
    this.retrying[name] = { busy: true };
    cx.notify();
    cx.spawn(async cx => {
      const failed = message => notify({ title: `Couldn't reconnect to ${name}`, body: message, level: "error" });
      try {
        const r = await hc(["machine", "login", name, "--json"]);
        let error = null;
        if (r.code !== 0) {
          try { error = JSON.parse(r.stdout || r.stderr).error ?? null; } catch {}
          error ??= { message: (r.stderr || r.stdout || "hc machine login failed").trim() };
        }
        if (!error) notify({ title: `Reconnected to ${name}`, level: "success", timeout: 4000 });
        else if (/terminal/i.test(error.message ?? "") || /types the password/i.test(error.hint ?? "")) await this.loginInTerminal(name, failed);
        else failed(error.message);
      } catch (e) {
        failed(String(e?.message ?? e));
      }
      this.retrying[name] = { busy: false };
      this.refreshHosts(cx);
      cx.notify();
    });
  }

  async loginInTerminal(name, failed) {
    const slug = name.toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 20);
    const r = await hc(["run", "--bg", "--json", "--no-parent", "--name", `login-${slug}-${Date.now().toString(36).slice(-5)}`,
      "--", "hc", "machine", "login", name]).catch(() => null);
    let address = null;
    try { address = r?.code === 0 ? JSON.parse(r.stdout).address : null; } catch {}
    if (!address) return failed(`Couldn't open a terminal for it. Run \`hc machine login ${name}\` in one.`);
    openOverlay({
      kind: "dialog",
      key: `machine-login-${name}`,
      width: 640,
      height: 300,
      layout: {
        type: "column",
        children: [
          { type: "block", size: { px: 34 }, content: { mod: "machine-sidebar", props: { loginBar: name, terminal: address } } },
          { type: "block", content: { terminal: address } },
        ],
      },
    });
  }

  /** The login dialog's title bar. */
  loginBar(t) {
    const { loginBar: name, terminal } = props();
    return h_flex()
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.chrome ?? t.background)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .child(svg("mods/machine-sidebar/icons/hard-drive.svg").size(13).flex_none().text_color(t.dim))
      .child(div().flex_none().text_color(t.foreground).font_medium().child(`Log in to ${name}`))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child("Type the password or code below; this closes when it connects."))
      .child(div()
        .id("login-close")
        .size(20)
        .flex_none()
        .rounded(5)
        .flex()
        .items_center()
        .justify_center()
        .text_color(t.dim)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Cancel")
        .on_click(() => {
          run("terminal.kill", { terminal });
          closeOverlay(props().overlay);
        })
        .child(svg("mods/machine-sidebar/icons/x.svg").size(12)));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  /**
   * Shows the next (dir 1) or previous (-1) of the shown agent and its sub-agents, in the list's order, in the agent's
   * pane: its chat, or its terminal where that's the view it was left in.
   */
  stepSub(dir) {
    const f = focused(), list = agents();
    const mine = list.filter(a => a.tab === f?.tab && a.space === f?.space);
    const agent = mine.find(a => a.address === f.terminal) ?? mine[0];
    if (!agent || atHome(layout)) return;
    const members = family(terminals(), agent.address, new Set(list.map(a => a.address)));
    if (members.length < 2) return;
    const next = stepIn(members, f.shown ?? agent.address, dir);
    run("terminal.show", next === agent.address ? { pane: agent.pane } : { pane: agent.pane, terminal: next });
  }

  /** Shows a sub-agent's chat in the pane of the agent it's under; one the chat can't read is peeked at instead. */
  openSub(addr) {
    const all = terminals(), list = agents();
    const parent = parentIn(all, addr, new Set(list.map(a => a.address)));
    const pane = list.find(a => a.address === parent)?.pane;
    if (!pane || !readable(all.find(x => x.address === addr))) { this.peek(addr); return; }
    run("terminal.show", { pane, terminal: addr });
    showWork(run, layout);
    setShared(CHAT_KEYS, Date.now());
  }

  /** Shows an agent in its pane, in place of a sub-agent shown there (herdr's pane.focus puts it back). */
  openAgent(pane) {
    run("pane.focus", { pane });
    showWork(run, layout);
    setShared(CHAT_KEYS, Date.now());
  }

  /** Initialises the Ctrl+Shift+A live agent search dialog (props `{ agentSearch: true }`). */
  initSearch(cx) {
    this.searchQuery = "";
    this.searchAt = 0;
    this.searchHandle = cx.focus_handle();
    this.searchScroll = ScrollHandle.new();
    this.searchInput = InputState.new({ placeholder: "Search agents, sub-agents, folders, machines…" });
    this.searchInput.on("change", (_e, cx) => {
      this.searchQuery = this.searchInput.value();
      this.searchAt = 0;
      this.searchScroll.scroll_to_item(0);
      cx.notify();
    });
    this.searchInput.on("submit", () => this.jumpSearch(this.searchItems()[this.searchAt]));
    this.searchInput.focus();
    cx.timer.after(100, () => this.searchInput.focus());
  }

  /** Live agents and sub-agents matching the current search query. */
  searchItems() {
    const all = terminals();
    const kids = kidsIn(all);
    const items = buildAgentSearchItems({
      agents: agents(),
      terminals: all,
      machines: machines(),
      spaces: spaces(),
      panes: panes(),
      titles: shared("herdr-chat.titles") ?? null,
      localLabel: localMachineLabel(),
      namedSession,
      namedSub,
      folderName,
      kidsOf: addr => kids.get(addr) ?? [],
      kidStatus,
    });
    return filterAgentSearch(items, this.searchQuery);
  }

  /** Jumps directly to a chosen agent or sub-agent chat and closes the search dialog. */
  jumpSearch(item) {
    if (!item) return;
    closeOverlay(props().overlay);
    if (item.isSub) {
      this.openSub(item.address);
    } else if (item.pane) {
      this.openAgent(item.pane);
    } else {
      run("agent.focus", { terminal: item.address });
      showWork(run, layout);
      setShared(CHAT_KEYS, Date.now());
    }
  }

  /** The Ctrl+Shift+A live agent search dialog: filters agents and sub-agents across machines, Enter jumps straight in. */
  agentSearch(t) {
    const items = this.searchItems();
    this.searchAt = items.length ? Math.max(0, Math.min(this.searchAt, items.length - 1)) : 0;
    const statusLabel = { blocked: "needs you", working: "working", done: "finished" };
    const statusColor = st => (st === "blocked" ? t.blocked : st === "working" ? (t.working ?? t.accent) : st === "done" ? t.done : t.dim);
    const row = (item, idx) => {
      const on = idx === this.searchAt;
      const meta = [item.machine, item.folder, item.branch, item.isSub && item.parentTitle ? `in ${item.parentTitle}` : ""].filter(Boolean).join(" · ");
      const glyph = icon(item.program, 14, on ? t.foreground : t.muted, t)
        ?? svg("mods/machine-sidebar/icons/bot.svg").size(14).flex_none().text_color(on ? t.foreground : t.muted);
      return h_flex().id(`ag-search-${item.address}`).w_full().h(42).flex_none().px(10).gap(10).items_center().rounded(7).cursor_pointer()
        .when(on, el => el.bg(t.hover)).hover(s => s.bg(t.hover))
        .on_click(() => this.jumpSearch(item))
        .child(glyph)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().w_full().gap(6).items_center()
            .when(item.isSub, el => el.child(div().flex_none().text_size(11).text_color(t.dim).child("↳")))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).when(on, el => el.font_medium()).child(item.title)))
          .when(Boolean(meta), el => el.child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(meta))))
        .when(Boolean(statusLabel[item.status]), el => el.child(h_flex().flex_none().gap(5).items_center()
          .child(div().size(6).rounded(3).bg(statusColor(item.status)))
          .child(div().text_size(10.5).text_color(statusColor(item.status)).child(statusLabel[item.status]))));
    };
    return v_flex()
      .id("agent-search")
      .track_focus(this.searchHandle)
      .size_full()
      .min_h(0)
      .p(14)
      .gap(10)
      .bg(t.popover ?? t.surface)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); return; }
        if (!items.length) return;
        if (k === "down") this.searchAt = (this.searchAt + 1) % items.length;
        else if (k === "up") this.searchAt = (this.searchAt + items.length - 1) % items.length;
        else return;
        this.searchScroll.scroll_to_item(this.searchAt);
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child("Find agent"))
        .child(div().text_size(11).text_color(t.dim).child(`${items.length} ${items.length === 1 ? "agent" : "agents"}`))
        .child(div().id("agent-search-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => closeOverlay(props().overlay)).child("Esc")))
      .child(h_flex().h(34).flex_none().px(10).gap(8).items_center().rounded(8).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/machine-sidebar/icons/search.svg").size(14).flex_none().text_color(t.dim))
        .child(Input.new(this.searchInput).flex_1().h_full().text_size(12.5).text_color(t.foreground))
        .when(Boolean(this.searchQuery), el => el.child(div().id("agent-search-clear").size(18).flex_none().rounded(4).flex().items_center().justify_center().cursor_pointer()
          .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.searchInput.set_value(""); this.searchQuery = ""; this.searchAt = 0; this.searchScroll.scroll_to_item(0); cx.notify(); })
          .child(svg("mods/machine-sidebar/icons/x.svg").size(10)))))
      .child(items.length
        ? v_flex().id("agent-search-list").flex_1().min_h(0).w_full().overflow_y_scroll().track_scroll(this.searchScroll).gap(2)
          .children(items.map((item, i) => row(item, i)))
        : v_flex().flex_1().min_h(0).items_center().justify_center().text_size(12).text_color(t.dim).child("No matching agents"))
      .child(h_flex().flex_none().pt(4).border_t(1).border_color(t.border).text_size(10.5).text_color(t.dim)
        .child("↑↓ navigate · Enter open · Esc close"));
  }

  /** Live sub-agents of `addr`, depth first, each with the tree lines in front of it. */
  tree(all, addr, lead = []) {
    const kids = kidsIn(all).get(addr) ?? [];
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact, all) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    const bright = on || st !== "idle";
    const color = on ? t.accent : compact && bright ? t.foreground : t.muted;
    const ring = this.hoveredSub === k.address ? t.hover : on ? t.raised : t.surface;
    const orb = this.isClassic() ? null : this.orbFor(t, k.address, st);
    const pic = this.isClassic() ? icon(k.program, 14, color, t)
      : agentPic(t, orb ? null : k.program, 14, color, ring, true, null, null, orb);
    const name = namedSub(k, all, this.look?.titles) || k.address;
    const box = h_flex().id(`sub-${k.address}`).relative().h(26).flex_none().items_center().rounded(8)
      .when(on, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_hover((over, cx) => {
        if (over) this.hoveredSub = k.address; else if (this.hoveredSub === k.address) this.hoveredSub = null;
        cx.notify();
      })
      .on_click(() => this.openSub(k.address))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openAgentMenu(k.address, true, cx); });
    if (compact) return box.justify_center().tooltip(name).child(pic ?? this.status(t, { status: st }, true));
    return box
      .pl(this.isClassic() ? 17 * s.lines.length + 17 : 23 * s.lines.length + 9)
      .pr(8)
      .text_size(12.5)
      .children(this.isClassic()
        ? s.lines.flatMap((l, j) => l ? [div().absolute().left(17 + 17 * j).top(0).w(1).bg(mix(t.dim, t.surface, 0.4))
          .when(l === "└", el => el.h(13)).when(l !== "└", el => el.bottom(0))] : [])
        : s.lines.flatMap((l, j) => treeLines(t, 15 + 23 * j, 13, l === "│" || l === "├", l === "├" || l === "└")))
      .when(Boolean(pic), el => el.child(div().mr(this.isClassic() ? 8 : 10).child(pic)))
      .when(Boolean(orb) && Boolean(k.program?.icon), el => el.child(div().mr(6).flex_none().tooltip(k.program?.name ?? "").child(icon(k.program, 11, t.dim, t))))
      .child(div().flex_1().truncate().text_color(st === "working" && monochrome(t) ? WHITE : on ? t.foreground : t.muted).child(name))
      .child(this.status(t, { status: st, address: k.address, orbed: Boolean(orb) }));
  }

  /** The machine's panes that aren't agents: a shell, a dev server, lazygit. */
  plainTerminals(machine) {
    return (this.look?.plain ?? this.plainByMachine(agents(), panes())).get(machine.name ?? "") ?? [];
  }

  /** Every machine's plain terminals (plainTerminals), by machine name ("" for this computer), from `list` and `open`. */
  plainByMachine(list, open) {
    const agentPanes = new Set(list.map((a) => a.pane).filter(Boolean)), by = new Map();
    for (const p of open) {
      if (!p.terminal || agentPanes.has(p.pane)) continue;
      const key = p.terminal.includes("/") ? p.terminal.split("/")[0] : "";
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(p);
    }
    return by;
  }

  /**
   * The machine's plain terminals at the bottom of its group, under its agents, a row each: the program's icon in the
   * agent cards' icon column (their 2 px stripe and 8 px padding), the program running now, its folder. A click focuses
   * the pane and shows the Terminal view, as a shell has no chat. In Classic their count is in the machine's header. On
   * the rail (compact) just the icon, centred as the agents' are, with the rest in its tooltip.
   */
  terminalRows(t, machine, compact = false) {
    const shown = this.look ? this.look.pane : atHome(layout) ? null : focused()?.pane;
    return this.plainTerminals(machine).map((p) => {
      const on = p.pane === shown, name = p.program?.name || p.title || "shell", where = folderName(p.cwd);
      const pic = icon(p.program, 16, on ? t.accent : t.muted, t) ?? svg("mods/machine-sidebar/icons/terminal.svg").size(15).flex_none().text_color(on ? t.accent : t.muted);
      const open = () => {
        run("pane.focus", { pane: p.pane });
        showWork(run, layout);
        if (find(layout(), "chat-view")) run("layout.select", { stack: "chat-view", child: "terminal-panel" });
      };
      const box = h_flex().id(`term-${p.pane}`).h(28).flex_none().items_center().rounded(6).border_l(2)
        .border_color(on && compact ? t.accent : t.surface).when(on, (el) => el.bg(compact ? t.selected : t.raised))
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .tooltip([name, p.title && p.title !== name ? p.title : "", p.cwd].filter(Boolean).join(" · "))
        .on_click(open);
      if (compact) return box.justify_center().pr(2).child(h_flex().w(16).flex_none().justify_center().child(pic));
      return box.pl(8).pr(8).gap(10).text_size(12.5)
        .child(h_flex().size(16).flex_none().items_center().justify_center().child(pic))
        .child(div().flex_none().text_color(on ? t.foreground : t.muted).child(name))
        .when(Boolean(where), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(where)));
    });
  }

  /**
   * Publishes each session's title as the tree names it (shared `agents.titles`, by address), so the chat names a
   * message another agent sent by its sender's title rather than its terminal id: sub-agents as their rows name them,
   * agents with a tab by `titleOf` (the tree's label). Only agents count (a plain shell's "bash" names nothing), and a
   * helper terminal an agent started takes its parent's title. Shared state is written only when a title changes.
   */
  publishTitles(all, list, titleOf) {
    const titles = Object.fromEntries([
      ...all.filter(k => k.status || k.name).map(k => [k.address, namedSub(k, all, this.look?.titles)]),
      ...list.map(a => [a.address, titleOf(a)]),
    ].filter(([address, v]) => address && v));
    for (const k of all) if (!titles[k.address] && titles[k.parent]) titles[k.address] = titles[k.parent];
    const key = JSON.stringify(titles);
    if (key !== this.titlesKey) { this.titlesKey = key; setShared("agents.titles", titles); }
  }

  /**
   * The orb that stands in for an agent's bot in Monochrome (Tree): its own while it works, listening while it needs
   * you, and breathing while it's idle or done. It appears only in Monochrome.
   */
  orbFor(t, address, status) {
    if (!orbsOn(t) || !address) return null;
    return orb("machine-sidebar", status === "working" ? workState(address) : status === "blocked" ? "listening" : "breathing");
  }

  /**
   * An agent's status mark (compact: a ! for blocked, under a "Needs you" header); hovering any of them gives the
   * context window used. In Monochrome a working agent's mark is its orb and one that needs you leads with a listening
   * orb (orbs.js); with `orbed` the bot already carries it, so the mark leaves it out.
   */
  status(t, a, compact = false) {
    const context = a.address ? (this.look?.contexts ?? shared('agents.context') ?? {})[a.address] : null;
    const known = Number.isFinite(context?.percent);
    const percent = known ? Math.max(0, Math.min(100, context.percent)) : 0;
    const state = { working: "Working", done: "Finished · not yet viewed", blocked: "Needs you" }[a.status];
    const tip = a.address ? `Context: ${known ? contextText(percent) : "unavailable"}${state ? ` · ${state}` : ""}` : state;
    const mark = el => div().size(14).flex_none().flex().items_center().justify_center().when(Boolean(tip), d => d.tooltip(tip)).child(el);
    if (a.orbed && a.status === "working") return mark(div());
    const marker = orbsOn(t) && !a.orbed && a.address && (a.status === "working" || a.status === "blocked")
      ? orb("machine-sidebar", a.status === "working" ? workState(a.address) : "listening") : null;
    if (a.status === "working" && marker) return mark(marker);
    if (a.status === "working") return mark(ring("machine-sidebar", t.working, 15, () => svg("mods/machine-sidebar/icons/spinner.svg")));
    if (a.status === "done") return mark(svg("mods/machine-sidebar/icons/circle-check.svg").size(13).flex_none().text_color(alertColors(t).done));
    if (a.status === "blocked" && compact && marker) return mark(marker);
    if (a.status === "blocked" && compact) return mark(div().size(14).rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!"));
    if (a.status === "blocked" && marker) return h_flex().flex_none().gap(6).items_center().child(mark(marker))
      .child(div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center()
        .when(Boolean(tip), d => d.tooltip(tip)).child("Needs you"));
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center()
      .when(Boolean(tip), d => d.tooltip(tip)).child("Needs you");
    if (compact) return (known ? contextBar(t, percent, 14) : div().w(14).h(3).flex_none().rounded_full().bg(t.border)).when(Boolean(tip), d => d.tooltip(tip));
    return div().size(14).flex_none();
  }

  /** A machine's folders the menu lists for a new terminal: Home's choices there (open ones, then remembered). */
  machineFolders(machine) {
    return folderChoices(machine, spaces(), panes(), shared(KEPT_FOLDERS));
  }

  /** A machine's home folder: this computer's at once, another's as learnt by learnHome, null until then. */
  machineHome(machine) {
    return machine === null ? home() : (shared(MACHINE_HOMES) ?? {})[machine] ?? null;
  }

  /** Asks a machine for its home folder once (`hc exec`), keeping it in shared state for its menu's New terminal. */
  learnHome(machine, cx) {
    if (machine === null || this.machineHome(machine)) return;
    cx.spawn(async () => {
      const r = await hc(["exec", "--on", machine, 'printf %s "$HOME"']).catch(() => null);
      const path = (r?.stdout ?? "").trim();
      if (path.startsWith("/")) setShared(MACHINE_HOMES, { ...(shared(MACHINE_HOMES) ?? {}), [machine]: path });
    });
  }

  /** A machine's right-click menu (props `{ machineMenu }`: its name, "@local" for this computer). */
  machineMenu(t, machine) {
    const folders = this.machineFolders(machine);
    const item = it => it.heading
      ? div().h(22).flex_none().px(8).pt(4).text_size(11).text_color(t.dim).child(it.label)
      : h_flex().id(`menu-${it.id}`).h(28).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.hover)).text_size(12.5).text_color(t.foreground)
        .when(Boolean(it.tip), el => el.tooltip(it.tip))
        .on_click(() => this.carryOutMachine(it.id, machine, folders))
        .child(svg(`mods/machine-sidebar/icons/${it.glyph}.svg`).size(13).flex_none().text_color(t.muted))
        .child(div().flex_1().truncate().child(it.label));
    const groups = machineMenuItems({ folders, local: machine === null });
    return v_flex().size_full().p(5).bg(t.popover ?? t.surface).text_color(t.foreground)
      .children(groups.flatMap((g, i) => [...(i ? [div().h(1).mx(4).my(4).flex_none().bg(t.border)] : []), ...g.map(item)]));
  }

  /** How tall a machine's menu is: its items, its folders' heading and the rule between its groups. */
  machineMenuHeight(machine) {
    const groups = machineMenuItems({ folders: this.machineFolders(machine), local: machine === null });
    return groups.flat().reduce((sum, it) => sum + (it.heading ? 22 : 28), 0) + (groups.length - 1) * 9 + 12;
  }

  /** Carries out a machine menu item (agent-menu.js's machineActionOf), closing the menu. */
  carryOutMachine(id, machine, folders) {
    const plan = machineActionOf(id, machine, folders);
    if (!plan) return;
    const terminal = where => {
      const [command, args] = where
        ? startCommand({ machine, folder: where, agent: null }, spaces(), panes())
        : homeTerminal(machine, this.machineHome(machine), spaces());
      run(command, args);
      showWork(run, layout);
    };
    if (plan.pick) {
      pickFolder({ prompt: "Where should the terminal start?" }).then(f => { closeOverlay(props().overlay); if (f) terminal(f); });
      return;
    }
    closeOverlay(props().overlay);
    if (plan.start) showHome(run, layout, setShared, { machine });
    if (plan.terminal) terminal(plan.terminal.folder);
  }

  /** What the agent menu and message box know of an agent or sub-agent: its name, tab, folder and whether it's pinned. */
  menuTarget(address) {
    const a = agents().find(x => x.address === address) ?? terminals().find(x => x.address === address);
    if (!a) return null;
    const tab = spaces().flatMap(s => s.tabs).find(x => x.id === a.tab);
    const pane = tab ? lead(tab, panes()) : null;
    const name = namedSession(pane ?? a, address) || a.program?.name || a.title || address;
    const folder = agentFolder(a, pane) || a.cwd || null;
    const pinned = JSON.parse(localStorage.getItem("pins") ?? "[]").includes(address);
    return { agent: { address, name, tab: tab?.id ?? null }, folder, pinned, tabPanes: tab ? panes().filter(p => p.tab === tab.id).length : 0 };
  }

  /** An agent's right-click menu items: a sub-agent the chat can't read has no chat to open. */
  agentItems(target, sub) {
    const chat = !sub || readable(terminals().find(x => x.address === target.agent.address));
    return menuItems({ sub, pinned: target.pinned, tab: target.agent.tab, folder: target.folder, without: chat ? [] : ["chat"] });
  }

  /**
   * Opens an agent's right-click menu at the pointer, sized to its items, closing the row's details card and keeping it
   * shut until the pointer leaves the row, so the two never overlap.
   */
  openAgentMenu(address, sub, cx) {
    this.detailsTimer?.cancel();
    this.muted = address;
    this.detailsKey = null;
    cx.notify();
    const target = this.menuTarget(address);
    if (!target) return;
    const groups = this.agentItems(target, sub);
    const height = groups.reduce((sum, g) => sum + g.length * 28, 0) + (groups.length - 1) * 9 + 12;
    openOverlay({ mod: "machine-sidebar", kind: "popup", at: "pointer", width: 250, height, props: { agentMenu: address, sub } });
  }

  /** The right-click menu itself (props `{ agentMenu, sub }`): its groups of items, each carrying out its plan. */
  agentMenu(t, address, sub) {
    const target = this.menuTarget(address);
    if (!target) return div();
    const groups = this.agentItems(target, sub);
    const item = it => h_flex().id(`menu-${it.id}`).h(28).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer()
      .hover(s => s.bg(t.hover)).text_size(12.5).text_color(it.danger ? t.blocked : t.foreground)
      .on_click((_e, cx) => this.carryOut(it.id, target, cx))
      .child(svg(`mods/machine-sidebar/icons/${it.glyph}.svg`).size(13).flex_none().text_color(it.danger ? t.blocked : t.muted))
      .child(div().flex_1().child(it.label))
      .when(Boolean(it.keys), el => el.child(div().text_size(11).text_color(t.dim).child(it.keys)));
    return v_flex().size_full().p(5).bg(t.popover ?? t.surface).text_color(t.foreground)
      .children(groups.flatMap((g, i) => [...(i ? [div().h(1).mx(4).my(4).flex_none().bg(t.border)] : []), ...g.map(item)]));
  }

  /** Carries out an agent menu item's plan (agent-menu.js's actionOf), closing the menu first. */
  carryOut(id, target, cx) {
    const plan = actionOf(id, target.agent, target);
    closeOverlay(props().overlay);
    if (id === "chat" && props()?.sub) { this.openSub(target.agent.address); return; }
    if (!plan) return;
    for (const [command, args] of plan.run ?? []) run(command, args);
    if (plan.view) {
      showWork(run, layout);
      if (find(layout(), "chat-view")) run("layout.select", { stack: "chat-view", child: plan.view });
    }
    if (plan.hc) hc(plan.hc).catch(() => notify({ title: "Couldn't interrupt it", level: "error" }));
    if (plan.pin !== undefined) {
      const pins = JSON.parse(localStorage.getItem("pins") ?? "[]").filter(p => p !== target.agent.address);
      localStorage.setItem("pins", JSON.stringify(plan.pin ? [...pins, target.agent.address] : pins));
      setShared(PINS_CHANGED, Date.now());
    }
    if (plan.copy) cx.write_to_clipboard(plan.copy);
    if (plan.start) showHome(run, layout, setShared, plan.start);
    if (plan.confirm) openOverlay({ mod: "confirm", kind: "dialog", width: 380, height: 170, props: plan.confirm });
    if (plan.form === "message")
      openOverlay({ mod: "machine-sidebar", kind: "popup", at: "pointer", width: 340, height: 120, props: { agentMessage: target.agent.address } });
  }

  /** The message box's input (props `{ agentMessage }`), focused, sending on Enter. */
  initMessage() {
    this.message = TextareaState.new({ placeholder: "Message it without leaving here", rows: 1 });
    this.message.set_auto_grow(1, 3);
    this.message.set_soft_wrap(true);
    this.message.on("change", (_e, cx) => cx.notify());
    this.message.on("submit", () => this.sendMessage());
    this.message.focus();
  }

  /** Sends the box's text to the agent, as if typed in its terminal and Enter pressed, and closes the box. */
  sendMessage() {
    const text = (this.message?.value() ?? "").trim();
    if (!text) return;
    const address = props().agentMessage;
    closeOverlay(props().overlay);
    hc(["send", "--", address, text]).catch(() => notify({ title: "Couldn't send the message", level: "error" }));
  }

  /** The message box: who it goes to, the input and a send button. Esc closes it, as any popup. */
  agentMessage(t, address) {
    const name = this.menuTarget(address)?.agent.name ?? address;
    const ready = Boolean((this.message?.value() ?? "").trim());
    return v_flex().size_full().p(10).gap(8).bg(t.popover ?? t.surface).text_color(t.foreground)
      .child(div().text_size(11.5).text_color(t.muted).truncate().child(`Message ${name}`))
      .child(h_flex().px(10).py(6).gap(8).items_center().rounded(8).bg(t.background).border_1().border_color(t.accent)
        .child(div().flex_1().min_w(0).text_size(12.5).child(Textarea.new(this.message).w_full().text_size(12.5)))
        .child(div().id("send-message").size(22).flex_none().rounded_full().bg(ready ? t.foreground : t.border).cursor_pointer()
          .flex().items_center().justify_center().on_click(() => this.sendMessage())
          .child(svg("mods/machine-sidebar/icons/arrow-up.svg").size(12).text_color(t.background))))
      .child(div().text_size(11).text_color(t.dim).child("Enter sends · Esc cancels"));
  }

  /**
   * Remembers, in shared state, the folders open on each machine (its terminals' and spaces'), so Home still offers
   * them once everything there is closed. Shared state is written only when a machine has a folder not yet remembered.
   */
  rememberFolders(all = spaces(), open = panes()) {
    let kept = shared(KEPT_FOLDERS) ?? {}, changed = false;
    for (const machine of new Set(all.map(s => s.machine ?? null))) {
      const next = remember(kept, machine, openFolders(machine, all, open));
      if (next) { kept = next; changed = true; }
    }
    if (changed) setShared(KEPT_FOLDERS, kept);
  }

  /**
   * The list. Herdr draws it again when what it reads changes, and the reads that land (machine details, hosts, past
   * sessions, system icons) redraw it themselves; what changes with time alone (an age shown, a stats sample going
   * stale, the day turning) books one redraw for the soonest of those moments (`this.wake`, bookRedraw), which the
   * once-a-second tick also checks by the wall clock (catchUpRedraw) in case a sleep held it back.
   */
  render(cx) {
    const t = theme();
    if (props()?.loginBar) return this.loginBar(t);
    if (props()?.agentMenu) return this.agentMenu(t, props().agentMenu, Boolean(props().sub));
    if (props()?.machineMenu) return this.machineMenu(t, props().machineMenu === "@local" ? null : props().machineMenu);
    if (props()?.agentMessage) return this.agentMessage(t, props().agentMessage);
    if (props()?.agentSearch) return this.agentSearch(t);
    this.wake = [];
    const collapsed = narrow();
    const showFolded = showFoldedAgents(shared(FOLDED_AGENTS));
    const now = Date.now();
    if (!collapsed && this.past.open) {
      const list = agents(), all = terminals();
      this.look = { classic: classic(), paths: shared("herdr-chat.paths") ?? {}, localLabel: localMachineLabel() };
      const view = v_flex()
        .size_full()
        .min_h(0)
        .bg(t.surface)
        .text_size(13)
        .child(div().h(10).flex_none())
        .child(this.pastPanel(t, all, list, now));
      bookRedraw(this, cx, soonest(this.wake, now), now);
      this.look = null;
      return view;
    }
    shared(PINS_CHANGED);
    this.pins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    const places = spaces(), open = panes();
    this.rememberFolders(places, open);
    const home = atHome(layout);
    if (!places.length && !home) showHome(run, layout, setShared);
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.look = {
      classic: classic(), contexts: shared("agents.context") ?? {}, titles: shared("herdr-chat.titles") ?? {},
      paths: shared("herdr-chat.paths") ?? {}, plain: this.plainByMachine(list, open), localLabel: localMachineLabel(),
    };
    const front = home ? null : focused(), shown = front?.shown ?? front?.agent;
    const subParent = shown && !this.listed.has(shown) ? parentIn(all, shown, this.listed) : null;
    const selected = subParent ? shown : (home ? null : list.find(a => a.focused)?.address ?? null);
    const selectionChanged = selected !== this.selectedAddress;
    this.selectedAddress = selected;
    this.look.pane = front?.pane;
    this.track(list, now);
    list = sortByOrder(list, this.order, (a) => a.address);
    this.prunePins(all);
    const pinned = this.pins.map((p) => list.find((a) => a.address === p)).filter(Boolean);
    const rest = list.filter((a) => !this.pins.includes(a.address));
    list = [...pinned, ...rest];

    const activeAgent = subParent ?? selected;
    const activeSubRow = (a, subs = this.tree(all, a.address)) => {
      const hit = subParent === a.address ? subs.find(s => s.t.address === selected) : null;
      return hit ? [{ element: this.subRow(t, { ...hit, lines: ["└"] }, shown, collapsed, all), address: hit.t.address, parent: a.address }] : [];
    };

    const withKids = a => {
      const subs = this.tree(all, a.address);
      const r = { element: row(a, subs), address: a.address };
      if (this.folded.has(a.address)) return [r, ...activeSubRow(a, subs)];
      return [r, ...subs.map((s) => ({ element: this.subRow(t, s, shown, collapsed, all), address: s.t.address, parent: a.address }))];
    };

    /** The fold chevron; folded, the count too, colored by the most urgent one. */
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/machine-sidebar/icons/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    const lists = lookups(open, places), contexts = this.look.contexts, labels = new Map();
    const nameOf = (a) => {
      const tab = lists.tab(a);
      const pane = lists.lead(tab);
      const source = pane ?? { title: a.title, program: a.program, app: a.app };
      return namedSession(source, a.address, all, undefined, this.look.titles) || source.program?.name || folderName(pane?.cwd) || tab?.name || "";
    };
    const label = (a) => {
      if (!labels.has(a.address)) labels.set(a.address, nameOf(a));
      return labels.get(a.address);
    };

    /**
     * In Tree with the Health context bar, a corner mark shows finished or blocked agents.
     * Working agents show an orb or a ring beside the name.
     */
    const row = (a, subs) => {
      const on = a.focused && !home;
      const logoStatus = !this.isClassic() && healthBars() && Boolean(a.program?.icon) && !orbsOn(t)
        && a.status !== "working";
      const finished = logoStatus && a.status === "done", asks = logoStatus && a.status === "blocked";
      const ring = this.hovered === a.address ? t.hover : on ? t.selected : t.surface;
      const iconColor = logoStatus ? (on ? t.foreground : t.muted) : on ? t.accent : t.muted;
      const orb = this.isClassic() ? null : this.orbFor(t, a.address, a.status);
      const pic = this.isClassic() ? icon(a.program, 16, on ? t.accent : t.muted, t)
        : agentPic(t, orb && !collapsed ? null : a.program, 16, iconColor, ring, false, asks ? t.working : null, asks ? "ask" : finished ? "done" : null, orb);
      const idle = logoStatus ? !on : a.status === "idle" && !on;
      const isPinned = this.pins.includes(a.address);
      const full = isPinned;
      const name = label(a) || a.space_name || "";
      const folder = folderName(agentFolder(a, lists.lead(lists.tab(a)), all, this.look.paths));
      const branch = lists.branch(a);
      const where = [[folder !== name ? folder : "", "folder"], [branch, "branch"], [full && a.space_name !== name ? a.space_name : "", "layers"]].filter(([text]) => text);
      const context = contexts[a.address];
      const used = Number.isFinite(context?.percent) ? Math.max(0, Math.min(100, context.percent)) : null;
      const barWidth = pic ? 14 : 36;
      const bar = used == null ? null : contextBar(t, used, barWidth).tooltip(`Context: ${contextText(used)}`);
      const machineOf = x => x.includes("/") ? x.split("/")[0] : "";
      const draggable = !isPinned;
      const dragging = this.drag?.moved && this.drag.address === a.address;
      const dropHere = this.drag?.moved && this.drop?.target === a.address;
      const card = v_flex()
        .id(`ag-${a.address}`)
        .relative()
        .py(6)
        .gap(2)
        .flex_none()
        .rounded(6)
        .border_l(2).border_color(on ? t.accent : t.surface)
        .when(on, (el) => el.bg(t.selected))
        .when(dragging, (el) => el.opacity(0.45))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) { this.hovered = a.address; this.detailsEnter(a.address, cx); }
          else { if (this.hovered === a.address) this.hovered = null; if (this.muted === a.address) this.muted = null; this.detailsLeave(a.address, cx); }
          cx.notify();
        })
        .child(this.hang(a.address, () => this.agentDetails(t, a, all, name, lists)))
        .when(draggable, el => el
          .on_mouse_down("left", (e) => { this.drag = { address: a.address, machine: machineOf(a.address), y: e.position.y, moved: false }; this.drop = null; })
          .on_mouse_move((e, cx) => {
            const d = this.drag;
            if (!d) return;
            if (!d.moved && Math.abs(e.position.y - d.y) > 4) d.moved = true;
            if (!d.moved) return;
            const drop = d.address !== a.address && machineOf(a.address) === d.machine ? { target: a.address, after: e.local_position.y > 22 } : null;
            if (drop?.target !== this.drop?.target || drop?.after !== this.drop?.after) { this.drop = drop; cx.notify(); }
          })
          .on_mouse_up("left", (_e, cx) => {
            const d = this.drag;
            if (d?.moved) {
              if (this.drop) this.moveTo(d.address, this.drop.target, this.drop.after);
              this.dragged = true;
            }
            this.drag = null; this.drop = null;
            cx.notify();
          }))
        .on_click(() => {
          if (this.dragged) { this.dragged = false; return; }
          this.openAgent(a.pane);
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openAgentMenu(a.address, false, cx); })
        .when(dropHere, el => el.child(div().absolute().left(6).right(6).h(2).rounded_full().bg(t.accent).when(this.drop.after, d => d.bottom(-1)).when(!this.drop.after, d => d.top(-1))));
      if (collapsed) {
        return card.pr(2)
          .child(h_flex().items_center().justify_center()
            .child(h_flex().w(16).flex_none().justify_center().when(Boolean(pic), el => el.child(pic)))
            .child(div().w(0).overflow_hidden().child(" "))
            .when(subs.length > 0 || (a.status === "blocked" && !asks), el => el.child(div().w(0).h(18).flex_none())))
          .child(div().relative().w_full().text_size(11.5).child(div().w(0).overflow_hidden().child(" "))
            .child(h_flex().absolute().top(0).bottom(0).left(0).right(0).items_center().justify_center()
              .child(this.status(t, logoStatus ? { ...a, status: "idle" } : { ...a, orbed: Boolean(orb) }, true))));
      }
      return card.px(8)
        .child(h_flex().w_full().gap(8).items_center()
          .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`).ml(-2).mr(2)
            .when(subs.length > 0, el => el.on_click((_e, cx) => {
              cx.stop_propagation();
              this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
              cx.notify();
            })).child(pic)))
          .child(div().flex_1().min_w(0).truncate().text_color(a.status === "working" && monochrome(t) ? WHITE : idle ? t.muted : t.foreground).child(name))
          .when(subs.length > 0, el => el.child(fold(a, subs)))
          .when(!(finished || asks || a.status === "idle" || (orb && a.status === "working")),
            el => el.child(this.status(t, { ...a, orbed: Boolean(orb) }))))
        .child(h_flex().w_full().gap(8).items_center().text_size(11.5).text_color(t.dim)
          .when(Boolean(pic), el => el.child(h_flex().w(16).flex_none().ml(-2).mr(2).justify_center().when(Boolean(bar), c => c.child(bar))))
          .child(h_flex().flex_1().min_w(0).gap(10).items_center().overflow_hidden()
            .when(Boolean(orb) && Boolean(a.program?.icon), el => el.child(div().flex_none().tooltip(a.program?.name ?? "").child(icon(a.program, 11, t.dim, t))))
            .children(where.map(([text, glyph]) => h_flex().gap(4).items_center()
              .when(glyph === "folder", el => el.flex_none()).when(glyph !== "folder", el => el.min_w(0))
              .child(svg(`mods/machine-sidebar/icons/${glyph}.svg`).size(11).flex_none().text_color(t.dim))
              .child(div().min_w(0).truncate().child(text)))))
          .when(!pic && Boolean(bar), el => el.child(bar)));
    };

    /** Agents needing attention and the currently focused session remain under a folded group, hung from its band in Tree. */
    const foldedRows = (g) => {
      const kept = foldedMembers(g.members, activeAgent, Boolean(g.machine) && showFolded);
      if (!kept.length) return [];
      const blocks = kept.map(a => [{ element: row(a, []), address: a.address }, ...activeSubRow(a)]);
      return !g.machine || this.isClassic() || collapsed ? blocks.flat()
        : blocks.flatMap((block, i) => underMachine(t, block, i === blocks.length - 1, 17));
    };

    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const machine of this.sortMachines(machines())) {
      const machineKey = machine.name ?? "";
      groups.push({
        id: `machine-${machineKey || "local"}`,
        label: machine.name || localMachineLabel(),
        status: null,
        members: rest.filter(a => (a.address.includes("/") ? a.address.split("/")[0] : "") === machineKey),
        machine,
      });
    }
    setAgentOrder(groups.flatMap(g => g.members).map(a => a.address));
    this.publishTitles(all, list, a => label(a) || a.space_name || "");
    this.machineTops = groups.filter(g => g.machine && g.members.length).map(g => ({ machine: g.machine.name ?? "", top: g.members[0].address }));

    const usage = shared("usage.tokens");
    this.keepActivityDays(usage);

    /**
     * A machine without agents: what it is, or on the rail, in the same 26 px, a mark for it with the words in its
     * tooltip: a dash for no agents, a spinner while connecting, a cross when offline or waiting for a login.
     */
    const empty = (g) => {
      const ready = g.machine?.layout === "ready", loading = !ready && g.machine?.layout === "loading";
      const text = ready ? "No agents" : this.hosts[g.machine?.name]?.state === "needs_login" ? "Needs login" : loading ? "Connecting…" : "Offline";
      const mark = ready ? svg("mods/machine-sidebar/icons/minus.svg").size(12) : loading ? ring("machine-sidebar", t.muted, 13, () => svg("mods/machine-sidebar/icons/spinner.svg")) : svg("mods/machine-sidebar/icons/x.svg").size(11);
      return div().id(`empty-${g.id}`).h(26).flex_none().flex().items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.justify_center().tooltip(text).child(mark.flex_none().text_color(t.dim)))
        .when(!collapsed, el => el.pl(29).child(text));
    };
    /** A group's header: a machine's (inside its band, which folds it) or Pinned's (which folds itself). */
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const isMachine = Boolean(g.machine);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      const machineMark = () => div().relative().size(16).flex_none().flex().items_center().justify_center()
        .when(!this.isClassic(), d => d.child(div().absolute().left(-3).top(-3).size(22).rounded_full().bg(t.hover)))
        .child(svg(this.headerIcon(g.machine)).size(14).flex_none().text_color(t.muted));
      if (collapsed) {
        return h_flex().id(g.id).h(30).pt(isMachine ? 6 : 8).flex_none().items_center().justify_center().cursor_pointer()
          .tooltip(g.label)
          .when(!isMachine, el => el.on_click((_e, cx) => { open ? this.folded.add(g.id) : this.folded.delete(g.id); cx.notify(); }))
          .child(isMachine ? machineMark() : svg("mods/machine-sidebar/icons/pin.svg").size(12).flex_none().text_color(t.dim));
      }
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .when(!isMachine, el => el.on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        }))
        .when(isMachine, el => el.gap(8).text_size(13).font_semibold().pt(6).pl(10).child(machineMark()))
        .child(div().truncate().text_color(isMachine ? t.muted : t[g.status] ?? t.dim).child(g.label))
        .when(isMachine && this.isClassic(), (el) => {
          const n = this.plainTerminals(g.machine).length, count = (id, glyph, value, tip) => h_flex().id(id).gap(3).items_center()
            .font_medium().text_size(11).text_color(t.dim).tooltip(tip)
            .child(svg(`mods/machine-sidebar/icons/${glyph}.svg`).size(12).flex_none()).child(String(value));
          return el.child(h_flex().gap(8).items_center()
            .child(count(`agents-${g.id}`, "bot", g.members.length, `${g.members.length} agent${g.members.length === 1 ? "" : "s"}`))
            .when(n > 0, (row) => row.child(count(`terms-${g.id}`, "terminal", n, `${n} terminal${n === 1 ? "" : "s"} besides the agents`))));
        })
        .when(!isMachine && !open, (el) => el.child(div().font_medium().text_size(11).text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(Boolean(top) && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .when(!isMachine, el => el.child(svg("mods/machine-sidebar/icons/chevron-right.svg").size(11).flex_none().text_color(t.dim))))
        .when(isMachine, el => el.child(div().size(14).flex_none().flex().items_center().justify_center()
          .tooltip(open ? "Fold this machine's agents" : "Show this machine's agents")
          .child(svg(`mods/machine-sidebar/icons/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim))))
        .when(isMachine && Boolean(g.machine?.name) && g.machine?.layout !== "ready", el => {
          const name = g.machine.name;
          const busy = Boolean(this.retrying[name]?.busy);
          const state = (this.hosts[name]?.state ?? g.machine.layout).replace(/_/g, " ");
          return el.child(div()
            .id(`retry-${g.id}`)
            .size(14)
            .flex_none()
            .rounded(5)
            .flex()
            .items_center()
            .justify_center()
            .text_color(busy ? t.working ?? t.dim : t.dim)
            .hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip(busy ? `Reconnecting to ${name}…` : `${name}: ${state}. Click to reconnect.`)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.retry(name, cx);
            })
            .child(svg(`mods/machine-sidebar/icons/${busy ? "spinner" : "rotate-cw"}.svg`).size(busy ? 15 : 12)));
        });
    };
    const rows = groups.flatMap((g, index) => this.boxed(t, g, index, [
        ...(index > 0 && !(this.isClassic() && g.machine) ? [{ element: div().h(20).flex_none() }] : []),
        ...(g.machine ? [this.machineCard(t, g.machine, v_flex().id(`band-${g.id}`).w_full().pb(3).rounded(8).border_1()
          .when(this.isClassic(), el => el.rounded(0).bg(t.raised).border_color(t.raised).hover(s => s.bg(t.hover)))
          .when(!this.isClassic(), el => el.border_color("#00000000").hover(s => s.bg(t.hover)))
          .relative().cursor_pointer()
          .on_mouse_down("left", (e) => { this.mdrag = { key: g.machine.name ?? "", y: e.position.y, moved: false }; this.mdrop = null; })
          .on_mouse_move((e, cx) => {
            const d = this.mdrag;
            if (!d) return;
            if (!d.moved && Math.abs(e.position.y - d.y) > 4) d.moved = true;
            if (!d.moved) return;
            const key = g.machine.name ?? "";
            const drop = d.key !== key ? { target: key, after: e.local_position.y > 17 } : null;
            if (drop?.target !== this.mdrop?.target || drop?.after !== this.mdrop?.after) { this.mdrop = drop; cx.notify(); }
          })
          .on_mouse_up("left", (_e, cx) => {
            const d = this.mdrag;
            if (d?.moved) {
              if (this.mdrop) this.moveMachine(d.key, this.mdrop.target, this.mdrop.after);
              this.mdragged = true;
            }
            this.mdrag = null; this.mdrop = null;
            cx.notify();
          })
          .on_click((_e, cx) => {
            if (this.mdragged) { this.mdragged = false; return; }
            this.folded.has(g.id) ? this.folded.delete(g.id) : this.folded.add(g.id);
            cx.notify();
          })
          .when(Boolean(this.mdrag?.moved) && this.mdrop?.target === (g.machine.name ?? ""), el => el.child(div().absolute().left(6).right(6).h(2).rounded_full().bg(t.accent)
            .when(this.mdrop.after, d => d.bottom(-1)).when(!this.mdrop.after, d => d.top(-1))))
          .child(header(g)).when(this.isClassic(), el => el.child(collapsed ? this.railCpu(t, g.machine.name ?? null) : this.metricsRow(t, g.machine.name ?? null))))]
          .map(card => ({ element: this.isClassic() ? card : this.treeTop(t, g, collapsed, card, showFolded, activeAgent) })) : [{ element: header(g) }]),
        ...(this.folded.has(g.id) ? foldedRows(g) : !g.machine ? g.members.flatMap(withKids) : this.isClassic() ? [
          ...(g.members.length ? g.members.flatMap(withKids) : [{ element: empty(g) }]),
          ...this.terminalRows(t, g.machine, collapsed).map(element => ({ element })),
        ] : [
          ...(g.members.length ? [] : [{ element: empty(g) }]),
          ...((terms) => [...g.members.map(a => [withKids(a), 17]), ...terms.map(element => [[{ element }], 14])]
            .flatMap(([rows, at], n, all) => collapsed ? rows : underMachine(t, rows, n === all.length - 1, at)))(this.terminalRows(t, g.machine, collapsed)),
        ]),
      ]));
    if (selectionChanged && selected) {
      const index = rows.findIndex(row => row.address === selected && (row.parent ?? null) === subParent);
      if (index >= 0) {
        this.scrollHandle.scroll_to_item(index);
        this.scheduleRefade(cx);
      }
    }

    const view = v_flex()
      .size_full()
      .min_h(0)
      .bg(t.surface)
      .text_size(13)
      .child(div().h(10).flex_none())
      .when(list.length === 0 && !collapsed, d =>
        d.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(this.scrollArea(t, rows))
      .when(!collapsed, d => d.child(this.pastTrigger(t, all, list)))
      .when(!collapsed && shared("harness.activity") === true, d => d.child(this.activityRow(t)))
      .when(shared("harness.token-usage") === true && (collapsed || usagePlace(shared("harness.usage")) === "strip"), d => d.child(this.usageRow(t, collapsed, usage)));
    bookRedraw(this, cx, soonest(this.wake, now), now);
    this.look = null;
    return view;
  }

  /** A machine's rings in Classic (machineMetrics), noting when its sample goes stale. */
  metricsRow(t, machine) {
    this.wake?.push(statsStaleAt((shared("machine.stats") ?? {})[machine ?? "@local"]));
    return statsFor(machine, t);
  }

  /** Opens Past sessions from the top of the sidebar, refreshing every connected machine. */
  openPast(cx) {
    this.past.open = true;
    this.pastScrollHandle = VirtualListScrollHandle.new();
    this.pastFaded = [false, false];
    this.pastVisible = [0, 20];
    this.readPast(cx);
    cx.notify();
  }

  /** Closes Past sessions and returns to the agent list at its previous scroll position. */
  closePast(cx) {
    this.past.open = false;
    this.scheduleRefade(cx);
    cx.notify();
  }

  /**
   * Computes the memoized closed-session count (for the pinned trigger) or, when open, the single-pass grouped rows
   * and search-filtered rows (past-cache.js) without eager title formatting over off-screen items.
   */
  pastData(terms = terminals(), list = agents(), open = false) {
    const logs = this.openLogs(terms, list), logsKey = setKey(logs);
    if (!open) {
      this.pastTotal = keep(this.pastTotal, [this.pastKept, logsKey], () => pastCount(this.pastKept, logs));
      return { total: this.pastTotal.value, found: [], query: "" };
    }
    const online = new Set([pastKey(null), ...machines().filter(m => m.name && m.layout === "ready").map(m => m.name)]);
    const onlineKey = setKey(online);
    const query = this.pastQuery.value();
    this.pastGrouped = keep(this.pastGrouped, [this.pastKept, this.pastLinks, onlineKey, logsKey, rowTerms(terms)],
      () => pastListRows(this.pastKept, online, logs, this.pastLinks, terms));
    this.pastFound = keep(this.pastFound, [this.pastGrouped.value, query],
      () => filterPastRows(this.pastGrouped.value, query));
    return { total: this.pastGrouped.value.length, found: this.pastFound.value, query };
  }

  /**
   * The pinned Past sessions row below the scrollable agent list, always visible while scrolling: clicking it opens
   * Past sessions across the full sidebar zone. Nothing on the rail.
   */
  pastTrigger(t, terms = terminals(), list = agents()) {
    const { total } = this.pastData(terms, list, false);
    return v_flex().w_full().flex_none().px(8).pb(4)
      .child(div().h(1).mx(10).mt(4).mb(6).flex_none().bg(t.border))
      .child(h_flex().id("past-head").h(30).pl(10).pr(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer()
        .text_size(12.5).font_medium().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.openPast(cx))
        .child(svg("mods/machine-sidebar/icons/clock.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().text_color(t.muted).child("Past sessions"))
        .when(total > 0, el => el.child(div().text_size(11).text_color(t.dim).child(String(total))))
        .child(svg("mods/machine-sidebar/icons/chevron-right.svg").size(12).flex_none().text_color(t.dim)));
  }

  /**
   * Past sessions taking over the entire sidebar zone from the top: a pinned header with a close button back to the
   * agent list, a pinned search bar, and a virtualized scrollable list (v_virtual_list) so only visible rows are built
   * and laid out even across thousands of kept sessions or large sub-agent groups.
   */
  pastPanel(t, terms = terminals(), list = agents(), now = Date.now()) {
    const { total, found, query } = this.pastData(terms, list, true);
    const busy = this.past.busy.size > 0;
    const dayStamp = new Date(now).setHours(0, 0, 0, 0);
    const unfoldedKey = setKey(this.past.unfolded);
    this.pastFlat = keep(this.pastFlat, [found, unfoldedKey, dayStamp, busy, total > 0], () => {
      const items = [], sizes = [], byKey = new Map();
      let totalH = 0;
      const push = item => { items.push(item); sizes.push(item.h); byKey.set(item.key, item); totalH += item.h; };
      if (!found.length) {
        push({ kind: "note", key: "past-empty", h: 26, text: busy ? "Reading sessions…" : total ? "No session matches" : "No past sessions" });
      } else {
        for (const g of dayGroups(found, now)) {
          push({ kind: "day", key: `day:${g.label}`, h: 22, label: g.label });
          for (const r of g.items) {
            if (r.kind === "group") {
              const unfolded = r.opened || this.past.unfolded.has(r.key);
              push({ kind: "group", key: `g:${r.key}`, h: 48, g: r, unfolded });
              if (unfolded) {
                for (let i = 0; i < r.kids.length; i++) {
                  const s = r.kids[i];
                  push({ kind: "kid", key: `k:${r.key}:${pastKey(s.machine)}:${s.id}`, h: 26, s, last: i === r.kids.length - 1 });
                }
              }
            } else {
              const s = r.s;
              push({ kind: "session", key: `s:${pastKey(s.machine)}:${s.a}:${s.id}`, h: 48, s });
            }
          }
        }
      }
      return { items, sizes, byKey, totalH };
    });
    const { items, sizes, totalH } = this.pastFlat.value;
    this.pastTotalH = totalH;
    if (found.length) {
      this.wake?.push(nextDayAt(now));
      const [lo, hi] = this.pastVisible ?? [0, 20];
      for (let i = Math.max(0, lo); i < Math.min(items.length, Math.max(hi, lo + 20)); i++) {
        const it = items[i];
        if (it.kind === "session") this.wake?.push(ageChangesAt(it.s.at, now), it.s.offline ? ageChangesAt(it.s.seen, now) : null);
        else if (it.kind === "group") this.wake?.push(ageChangesAt(it.g.at, now));
        else if (it.kind === "kid") this.wake?.push(ageChangesAt(it.s.at, now));
      }
    }
    const classicMode = this.look?.classic ?? classic();
    const localLabel = this.look?.localLabel ?? localMachineLabel();
    const [above, below] = fadeEdges(this.pastScrollHandle.offset().y, totalH, this.pastScrollHandle.viewport_size().height);
    this.pastFaded = [above, below];
    const STEPS = 12;
    const fade = top => v_flex().absolute().left(0).right(0).h(32).when(top, el => el.top(0)).when(!top, el => el.bottom(0))
      .children(Array.from({ length: STEPS }, (_, i) => div().w_full().flex_1().bg(t.surface).opacity(top ? (STEPS - i) / STEPS : (i + 1) / STEPS)));
    return v_flex().flex_1().min_h(0).w_full()
      .child(v_flex().w_full().flex_none().px(8)
        .child(h_flex().id("past-bar").h(30).pl(10).pr(6).gap(8).flex_none().items_center()
          .child(svg("mods/machine-sidebar/icons/clock.svg").size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().text_size(12.5).font_semibold().text_color(t.foreground).child("Past sessions"))
          .when(busy, el => el.child(ring("machine-sidebar", t.dim, 12, () => svg("mods/machine-sidebar/icons/spinner.svg"))))
          .when(!busy && found.length > 0, el => el.child(div().text_size(11).text_color(t.dim).child(String(found.length))))
          .child(div().id("past-close").size(22).flex_none().rounded(5).flex().items_center().justify_center().cursor_pointer()
            .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Back to agents")
            .on_click((_e, cx) => this.closePast(cx))
            .child(svg("mods/machine-sidebar/icons/x.svg").size(12))))
        .child(h_flex().mx(6).mt(4).mb(6).h(28).px(8).gap(6).flex_none().items_center().rounded(6).border_1().border_color(t.border)
          .text_size(11.5)
          .child(svg("mods/machine-sidebar/icons/search.svg").size(12).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).child(Textarea.new(this.pastQuery).w_full().text_size(11.5)))
          .when(Boolean(query), el => el.child(div().id("past-clear").size(16).flex_none().rounded(4).flex().items_center().justify_center().cursor_pointer()
            .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Clear search")
            .on_click((_e, cx) => {
              this.pastQuery.set_value("");
              this.pastScrollHandle.scroll_to_item(0);
              this.scheduleRefade(cx, true);
              cx.notify();
            })
            .child(svg("mods/machine-sidebar/icons/x.svg").size(10))))))
      .child(v_flex().flex_1().min_h(0).w_full().relative()
        .on_size_change((size, cx) => {
          this.pastListW = (size?.width ?? 0) / (settings()?.zoom || 1);
          this.refade(cx, 0, true);
        })
        .on_mouse_move(e => { this.pastPointerX = (e.local_position?.x ?? 0) / (settings()?.zoom || 1); })
        .on_scroll_wheel((e, cx) => this.refade(cx, (e.delta?.y ?? 0) / (settings()?.zoom || 1), true))
        .child(v_virtual_list("past-list", items.length, sizes, i => items[i].key, range => {
          this.pastVisible = [range.start, range.end];
          const out = [];
          for (let i = range.start; i < range.end; i++) {
            const it = items[i];
            const el = it.kind === "day"
              ? div().h(22).pl(10).pt(5).flex_none().text_size(11).text_color(t.dim).child(it.label)
              : it.kind === "session" ? this.pastRow(t, it.s, now, classicMode, localLabel)
              : it.kind === "group" ? this.pastGroupHead(t, it.g, it.unfolded, now, classicMode, localLabel)
              : it.kind === "kid" ? this.pastKid(t, it.s, it.last, now)
              : div().h(26).pl(10).flex_none().flex().items_center().text_size(11.5).text_color(t.dim).child(it.text);
            out.push(div().w_full().h(it.h).px(8).child(el));
          }
          return out;
        }).track_scroll(this.pastScrollHandle).on_item_click((key, cx) => this.clickPastItem(key, cx)).size_full())
        .when(above, el => el.child(fade(true)))
        .when(below, el => el.child(fade(false))));
  }

  /**
   * Handles a click on a virtualized Past sessions row: reopens standalone sessions and sub-agents, and on a group
   * either toggles its sub-agent fold (when clicking its right chevron) or opens/reopens the group's head session.
   */
  clickPastItem(key, cx) {
    const it = this.pastFlat?.value?.byKey?.get(key);
    if (!it) return;
    if (it.kind === "session" || it.kind === "kid") { this.reopen(it.s); return; }
    if (it.kind !== "group") return;
    if (this.pastListW > 0 && this.pastPointerX >= this.pastListW - 38) {
      this.past.unfolded.has(it.g.key) ? this.past.unfolded.delete(it.g.key) : this.past.unfolded.add(it.g.key);
      cx.notify();
      return;
    }
    if (it.g.live) {
      const pane = agents().find(a => a.address === it.g.live.address)?.pane;
      run("pane.focus", pane ? { pane } : { terminal: it.g.live.address });
      showWork(run, layout);
    } else {
      this.reopen(it.g.head);
    }
  }

  /** A harness's logo for Past sessions, at `size`, or a bot when this computer doesn't know the harness. */
  pastMark(t, a, size) {
    return icon(this.pastPrograms?.[a], size, t.muted, t) ?? svg("mods/machine-sidebar/icons/bot.svg").size(size).flex_none().text_color(t.muted);
  }

  /** The chip naming a past session's machine, saying when it's offline. */
  pastChip(t, machine, offline, classicMode = this.isClassic(), localLabel = this.look?.localLabel ?? localMachineLabel()) {
    const where = machine ?? localLabel;
    const glyph = classicMode ? this.machineIcon({ name: machine }) : `mods/machine-sidebar/icons/${machine ? "server" : "laptop"}.svg`;
    return h_flex().flex_none().h(16).px(5).gap(3).items_center().rounded(4).bg(t.hover).text_size(10.5).text_color(t.dim)
      .child(svg(glyph).size(10).flex_none().text_color(t.dim))
      .child(offline ? `${where} · offline` : where);
  }

  /**
   * The header row of a sub-agent group (pastRows' group): the session that started them, or while it runs its
   * terminal, tagged running, with how many sub-agents; its right chevron unfolds sub-agents via clickPastItem.
   */
  pastGroupHead(t, g, unfolded, now, classicMode, localLabel) {
    const h = g.head ?? { a: g.live.a, title: g.live.title, machine: g.live.machine, cwd: g.live.cwd };
    const n = g.kids.length, plural = k => (k === 1 ? "" : "s");
    const tag = (text, color) => div().flex_none().h(16).px(5).rounded(4).bg(t.hover).text_size(10.5).text_color(color ?? t.dim)
      .flex().items_center().child(text);
    const tags = g.live
      ? [tag("running", t.working ?? t.foreground), tag(`${n} closed sub-agent${plural(n)}`)]
      : [this.pastChip(t, h.machine, h.offline, classicMode, localLabel), tag(`${n} sub-agent${plural(n)}${g.running ? `, ${g.running} running` : ""}`)];
    return v_flex().id(`past-group-${g.key}`).h(48).justify_center().px(10).gap(3).flex_none().rounded(6).cursor_pointer()
      .hover(el => el.bg(t.hover)).when(unfolded, el => el.bg(t.hover))
      .when(Boolean(h.offline), el => el.opacity(0.55))
      .tooltip(g.live ? "Show it: it's still running" : h.offline ? `${h.machine} is offline` : `Reopen in ${h.cwd}`)
      .child(h_flex().gap(8).items_center()
        .child(h_flex().size(14).flex_none().items_center().justify_center()
          .child(g.live ? ring("machine-sidebar", t.working ?? t.foreground, 13, () => svg("mods/machine-sidebar/icons/spinner.svg")) : this.pastMark(t, h.a, 14)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(displayTitle(h)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - g.at)))
        .child(div().id(`past-fold-${g.key}`).size(16).flex_none().rounded(4).flex().items_center().justify_center()
          .hover(el => el.bg(t.selected ?? t.raised)).tooltip(unfolded ? "Fold its sub-agents" : "Show its sub-agents")
          .child(svg(`mods/machine-sidebar/icons/chevron-${unfolded ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim))))
      .child(h_flex().pl(22).gap(6).items_center().min_w(0).children(tags));
  }

  /** One unfolded sub-agent row inside a past group, rendered on demand by the virtual list. */
  pastKid(t, s, last, now) {
    return h_flex().id(`past-kid-${pastKey(s.machine)}-${s.id}`).h(26).pl(20).pr(10).gap(8).flex_none()
      .items_center().rounded(6).cursor_pointer().hover(el => el.bg(t.hover)).when(s.offline, el => el.opacity(0.55))
      .tooltip(s.offline ? `${s.machine} is offline` : `Reopen in ${s.cwd}`)
      .child(div().w(12).h(26).flex_none().relative()
        .child(div().absolute().left(0).top(0).w(1).h(last ? 13 : 26).bg(t.border))
        .child(div().absolute().left(0).top(13).w(10).h(1).bg(t.border)))
      .child(this.pastMark(t, s.a, 12))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(displayTitle(s)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - s.at)));
  }

  /**
   * Writes down which live terminal started which (noteLinks) and finds each one's session log (matchLinks), kept in
   * localStorage LINKS_STORE, so Past sessions can group sub-agents under the session that started them. Says whether
   * either changed, so the list draws again only then. Each runs only when what it reads changed (pastLinker), as
   * matching every unmatched terminal against every kept session took a tenth of a second or more.
   */
  notePastLinks() {
    this.linkPast ??= pastLinker(noteLinks, matchLinks);
    const next = this.linkPast(this.pastLinks, terminals(), this.pastKept, shared("herdr-chat.paths"), Date.now());
    if (!next) return false;
    this.pastLinks = next;
    try { localStorage.setItem(LINKS_STORE, JSON.stringify(next)); } catch {}
    return true;
  }

  /** One past session: its harness, title and when, then its machine and folder; dimmed while its machine is offline. */
  pastRow(t, s, now, classicMode, localLabel) {
    const where = s.machine ?? localLabel;
    const mark = this.pastMark(t, s.a, 14);
    const chip = this.pastChip(t, s.machine, s.offline, classicMode, localLabel);
    return v_flex().id(`past-${pastKey(s.machine)}-${s.a}-${s.id}`).h(48).justify_center().px(10).gap(3).flex_none().rounded(6).cursor_pointer()
      .hover(el => el.bg(t.hover))
      .when(s.offline, el => el.opacity(0.55))
      .tooltip(s.offline ? `${where} is offline: listed as of ${duration(now - s.seen)} ago` : `Reopen in ${s.cwd}`)
      .child(h_flex().gap(8).items_center()
        .child(h_flex().size(14).flex_none().items_center().justify_center().child(mark))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(displayTitle(s)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - s.at))))
      .child(h_flex().pl(22).gap(6).items_center().min_w(0)
        .child(chip)
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(folderName(s.cwd) || s.cwd || "")));
  }

  /**
   * The logs of the sessions open as agents now, as past-sessions.js's openKey, so Past sessions leaves them out. `all`
   * and `list` are terminals() and agents().
   */
  openLogs(all = terminals(), list = agents()) {
    const paths = this.look?.paths ?? shared("herdr-chat.paths") ?? {};
    return new Set(list.map(a => {
      const log = sessionOf(a.address, all, paths)?.path;
      return log ? openKey(a.address.includes("/") ? a.address.split("/")[0] : null, log) : null;
    }).filter(Boolean));
  }

  /**
   * Lists the sessions on this computer and on every machine that can be reached, each with past_sessions.py run there
   * from where its kept list ends (sinceFor), merging only machines whose sessions changed and writing localStorage
   * once per refresh pass so idle refreshes do no disk writes or cache invalidations.
   */
  readPast(cx) {
    this.past.read = Date.now();
    const names = [null, ...machines().filter(m => m.name && m.layout === "ready").map(m => m.name)];
    cx.spawn(async cx => {
      if (!this.pastPrograms) {
        const known = await knownAgents().catch(() => []);
        this.pastPrograms = Object.fromEntries(known.filter(k => PAST_HARNESSES[k.key]).map(k => [k.key, k]));
      }
      if (!this.pastSource) this.pastSource = base64Utf8(await readFile(`${appHome()}/mods/machine-sidebar/past_sessions.py`, "utf8"));
      const fresh = names.filter(name => !this.past.busy.has(pastKey(name)));
      if (!fresh.length) return;
      for (const name of fresh) this.past.busy.add(pastKey(name));
      cx.notify();
      let dirty = false;
      await Promise.all(fresh.map(async name => {
        const opts = name ? { on: name, timeout: 20000 } : { timeout: 20000 };
        const since = sinceFor(this.pastKept, name, Date.now());
        const r = await python(["-c", listProgram(this.pastSource), String(PAST_PER_MACHINE), String(since)], opts).catch(() => null);
        this.past.busy.delete(pastKey(name));
        const items = r?.code === 0 ? parseListing(r.stdout) : null;
        let changed = false;
        if (items && listingChanged(this.pastKept, name, items, since === 0)) {
          this.pastKept = keepListing(this.pastKept, name, items, Date.now(), since === 0);
          dirty = true;
          changed = true;
        }
        if (changed || this.past.busy.size === 0) cx.notify();
      }));
      if (dirty) {
        try { localStorage.setItem(PAST_STORE, JSON.stringify(this.pastKept)); } catch {}
      }
    });
  }

  /**
   * Reopens past session `s` on its machine, in its folder, with its harness's resume command (as that machine's
   * knownAgents() starts the harness), in a tab of a space already there or a new one, as Home starts an agent.
   */
  reopen(s) {
    if (s.offline) {
      notify({ title: `${s.machine} is offline`, body: "Its sessions reopen once it's back.", level: "warning", timeout: 4000 });
      return;
    }
    (async () => {
      const known = await knownAgents(s.machine ? { on: s.machine } : undefined).catch(() => []);
      const ref = agentRef(known.find(k => k.key === s.a) ?? { key: s.a, name: PAST_HARNESSES[s.a] });
      if (ref && !sameAgentRef(shared(LAST_AGENT), ref)) setShared(LAST_AGENT, ref);
      const [command, args] = startCommand({ machine: s.machine, folder: s.cwd, agent: { run: resumeArgv(s, known) } }, spaces(), panes());
      run(command, args);
      showWork(run, layout);
    })();
  }

  /**
   * The list scrolls without a bar, and fades at the top (under the logo) and the bottom (over settings)
   * wherever more is out of sight that way. Agent rows extend their scroll bounds under the fades without
   * adding gaps between cards.
   */
  scrollArea(t, rows) {
    const [above, below] = fadeEdges(
      this.scrollHandle.offset().y,
      this.scrollHandle.content_size().height,
      this.scrollHandle.viewport_size().height,
    );
    this.faded = [above, below];
    const STEPS = 12;
    const fade = top => v_flex().absolute().left(0).right(0).h(32).when(top, el => el.top(0)).when(!top, el => el.bottom(0))
      .children(Array.from({ length: STEPS }, (_, i) => div().w_full().flex_1().bg(t.surface).opacity(top ? (STEPS - i) / STEPS : (i + 1) / STEPS)));
    return v_flex().flex_1().min_h(0).relative()
      .child(v_flex().id("ag-list").size_full().px(8).overflow_y_scroll().track_scroll(this.scrollHandle)
        .on_size_change((_size, cx) => this.refade(cx))
        .on_scroll_wheel((e, cx) => this.refade(cx, (e.delta?.y ?? 0) / (settings()?.zoom || 1)))
        .on_hover((on, cx) => { if (!on && (this.drag || this.mdrag)) { this.drag = null; this.drop = null; this.mdrag = null; this.mdrop = null; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { if (this.drag || this.mdrag) { this.drag = null; this.drop = null; this.mdrag = null; this.mdrop = null; cx.notify(); } })
        .children(rows.map(({ element, address }) => address
          ? v_flex().w_full().flex_none().my(-24).py(24).child(element)
          : element)))
      .when(above, el => el.child(fade(true)))
      .when(below, el => el.child(fade(false)));
  }

  /** Checks the handle's fades once after a programmatic or edge-crossing scroll settles, coalescing repeats. */
  scheduleRefade(cx, past = false) {
    const key = past ? "pastRefadeTimer" : "refadeTimer";
    if (this[key]) this[key].cancel();
    this[key] = cx.timer.after(20, cx => {
      this[key] = null;
      this.refade(cx, 0, past);
    });
  }

  /** Redraws only when a fade comes or goes, so mid-list scrolling triggers no redraws. */
  refade(cx, deltaY = 0, past = false) {
    const handle = past ? this.pastScrollHandle : this.scrollHandle;
    const faded = past ? this.pastFaded : this.faded;
    const scrollY = handle.offset().y;
    const contentH = past ? this.pastTotalH : handle.content_size().height;
    const viewportH = handle.viewport_size().height;
    if (!fadesChanged(faded, scrollY, contentH, viewportH, deltaY)) return;
    cx.notify();
    if (deltaY) {
      const now = fadeEdges(scrollY, contentH, viewportH);
      if (now[0] === faded[0] && now[1] === faded[1]) this.scheduleRefade(cx, past);
    }
  }
}
