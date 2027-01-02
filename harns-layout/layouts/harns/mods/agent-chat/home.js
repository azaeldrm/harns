import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { spaces, machines, panes, agents, focused, knownAgents, pickFolder, run, openOverlay, shared, setShared } from "herdr";
import { KEPT_FOLDERS, LAST_AGENT, agentRef, folderChoices, openFolders, pickAgent, remember, sameAgentRef, startCommand, tabsOn } from "./home-plan.js";
import { theme } from "./desktop-theme.js";
import { folderName } from "./paths.js";
import { programIcon } from "./ui/primitives.js";
import { MessageBox } from "./components/message-box.js";
import { harnessToStart, beforeStart } from "./harnesses/index.js";
import { firstMessage } from "./harnesses/routing.js";
import { placeAll, placeForStart } from "./images.js";
import { savedDraft, storeDraft, keptImage } from "./draft.js";
import { skillToken, menuTriggers } from "./model/skills.js";
import { ICONS } from "./common.js";

const TERMINAL = "Terminal";

/** The keys the new session's draft is kept under, and the last message started with, for ↑ to bring back. */
const DRAFT = "new-chat", LAST = "new-chat:last";

/** How long herdr gets to open the new tab before the message is given back, in ms. */
const OPEN_WAIT = 20000;

/**
 * Starting work: a box for the first message, then where and with what it starts. The box is the reply box's
 * (MessageBox), so images, the skill menu and the keys work as in a chat. Sending puts the images on the machine, then
 * runs one herdr `tab.new` or `space.new` with the agent as `argv` and the message as `task` (firstMessage), and the
 * agent names its own tab. The text and images stay in the box until that tab is open. `form` is "full" (Home's
 * screen: machine, folder and agent to choose), "space" (the tab bar's +: the active space's machine and folder, only
 * the agent to choose). `onStart` runs once it has started and `onEscape` on Esc, for the host to close or leave.
 */
export class Home extends MessageBox {
  constructor(cx, { form, onStart, onEscape }) {
    super(cx, { placeholder: "Describe a task or ask a question", rows: 2, most: form === "full" ? 10 : 6 });
    this.form = form;
    this.onStart = onStart;
    this.onEscape = onEscape;
    this.note = "";
    this.picked = [];
    this.agents = [];
    this.chosen = null;
    this.loadDraft();
    this.reset(cx, spaces().find(s => s.active)?.machine ?? null);
  }

  get key() { return DRAFT; }

  /** Puts the kept draft in the box. */
  loadDraft() {
    const draft = savedDraft(DRAFT);
    this.input.set_value(draft?.text ?? "");
    this.attachments = draft?.attachments ?? [];
    this.known = JSON.stringify(draft);
  }

  /** Leaves alone what loadDraft just put there, which another copy may have moved on from by the time it's saved. */
  keepDraft(cx) {
    const now = this.blank() && !this.input.value() ? null : { text: this.input.value(), attachments: this.attachments.map(keptImage) };
    if (JSON.stringify(now) !== this.known) super.keepDraft(cx);
  }

  saveDraft() {
    super.saveDraft();
    this.known = JSON.stringify(savedDraft(DRAFT));
  }

  /** Follows the draft when Home's other copy changed it (the + dialog and Home's screen share one). */
  followDraft(cx) {
    if (this.unsaved || this.starting || this.following || JSON.stringify(savedDraft(DRAFT)) === this.known) return;
    this.following = true;
    cx.timer.after(0, cx => {
      this.following = false;
      if (this.unsaved || this.starting) return;
      this.loadDraft();
      cx.notify();
    });
  }

  /** Keeps what's typed when the box closes before the pause it would wait for. */
  close() {
    if (this.unsaved) this.saveDraft();
  }

  /** The chosen agent as the skill menu takes one: not running yet, so known by its machine, folder and harness. */
  menuAgent() {
    const entry = this.agents.find(a => a.name === this.agent), harness = harnessToStart(entry?.key);
    if (!harness) return null;
    const cwd = this.folder ?? this.folders()[0] ?? "";
    return { address: `new/${this.machine ?? ""}/${harness.id}/${cwd}`, created: 0, pid: 0, machine: this.machine, cwd, harness: beforeStart(harness) };
  }

  /** Reads the chosen agent's skills once one is being typed, rather than on every machine Home is pointed at. */
  typed(cx) {
    this.note = "";
    const agent = this.menuAgent();
    if (agent && skillToken(this.input.value(), menuTriggers(agent.harness))) this.menu.warm(agent, "", cx);
  }

  send(cx) { this.start(cx); }
  queue(cx) { this.start(cx); }
  escape(_cx) { if (!this.starting) this.onEscape?.(); }

  /** ↑ in an empty box brings back the message last started with, for one whose agent failed to run. */
  lineKey(dir, cx) {
    const last = dir < 0 && this.blank() ? savedDraft(LAST) : null;
    if (!last) { super.lineKey(dir, cx); return; }
    this.input.set_value(last.text);
    this.input.set_selected_range({ start: last.text.length, end: last.text.length });
    this.attachments = last.attachments;
    this.keepDraft(cx);
    cx.notify();
  }

  /** Files dropped on Home's screen or dialog: attached, unless a plain terminal is chosen. */
  dropFiles(paths, cx) {
    if (this.agent !== TERMINAL) { super.dropFiles(paths, cx); return; }
    this.note = "A plain terminal takes no message: choose an agent to attach images.";
    cx.notify();
  }

  /**
   * Starts over on `machine` (null for this computer): `folder` chosen when given (else none), its agents read again,
   * the box focused. Switching machines inside Home passes `keepAgent` so an explicit agent pick on this screen stays.
   */
  reset(cx, machine, folder = null, { keepAgent = false } = {}) {
    this.machine = machine;
    this.folder = folder;
    if (!keepAgent) {
      this.chosen = null;
      this.agent = null;
    }
    if (folder) this.picked = [folder, ...this.picked.filter(f => f !== folder)];
    this.input.focus();
    this.load(cx);
  }

  /** The currently focused agent as a fallback reference before LAST_AGENT has ever been recorded. */
  focusedAgent() {
    const f = focused(), list = agents();
    if (!list?.length) return null;
    const hit = (f && (list.find(a => a.address === f.terminal) ?? list.find(a => a.tab === f.tab && a.space === f.space)))
      ?? list.find(a => a.focused);
    return hit ? agentRef({ key: hit.program?.key ?? hit.app, name: hit.program?.name }) : null;
  }

  /**
   * Reads which agents the chosen machine has installed; picks the agent chosen on this screen, else the latest used
   * agent (LAST_AGENT, or the focused agent before any has been stored), else the first installed agent.
   */
  load(cx) {
    const on = this.machine;
    this.loading = true;
    this.failed = false;
    cx.spawn(async cx => {
      let list = [];
      try { list = await knownAgents({ on }); } catch { this.failed = true; }
      if (on !== this.machine) return;
      this.agents = list.filter(a => a.installed);
      const last = shared(LAST_AGENT);
      this.agent = this.chosen === TERMINAL ? TERMINAL
        : (pickAgent(this.agents, this.chosen)
          ?? pickAgent(this.agents, last)
          ?? (!last ? pickAgent(this.agents, this.focusedAgent()) : null)
          ?? this.agents[0])?.name ?? TERMINAL;
      this.loading = false;
      cx.notify();
    });
  }

  /**
   * The folders offered on the chosen machine: ones picked here, then where its terminals and spaces are, then the
   * ones remembered there. In the "space" form, only where the active space's focused terminal is.
   */
  folders() {
    if (this.form === "space") return openFolders(this.machine, spaces(), panes()).slice(0, 1);
    const picked = this.machine === null ? this.picked : [];
    return [...picked, ...folderChoices(this.machine, spaces(), panes(), shared(KEPT_FOLDERS)).filter(f => !picked.includes(f))];
  }

  /**
   * Starts the chosen agent with the box's text and images where it was chosen, and remembers the folder. The box is
   * emptied only once herdr has opened the tab; until then a failure leaves it as it was, with the reason in `note`.
   */
  start(cx) {
    const on = this.machine, machine = machines().find(m => m.name === on);
    if (machine?.layout === "unavailable" || this.loading || this.starting) return;
    const agent = this.agents.find(a => a.name === this.agent) ?? null;
    const folder = this.folder ?? this.folders()[0] ?? null;
    const typed = agent ? this.input.value() : "", attached = agent ? this.attachments.slice() : [];
    this.starting = true;
    this.note = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        const placed = await placeAll(attached, `new/${on ?? ""}`, on, file => placeForStart(file, on));
        const first = agent ? firstMessage(harnessToStart(agent.key), agent.run, typed.trim(), placed) : null;
        const [command, args] = startCommand({ machine: on, folder, agent: first, task: first?.task }, spaces(), panes());
        const before = new Set(tabsOn(on, spaces()));
        run(command, args);
        await this.opened(cx, on, before);
        const kept = folder && remember(shared(KEPT_FOLDERS), on, [folder], true);
        if (kept) setShared(KEPT_FOLDERS, kept);
        if (agent) {
          const ref = agentRef(agent);
          if (ref && !sameAgentRef(shared(LAST_AGENT), ref)) setShared(LAST_AGENT, ref);
          this.started(typed, attached);
        }
        this.chosen = null;
        this.folder = null;
        this.starting = false;
        this.onStart?.();
      } catch (e) {
        this.starting = false;
        this.note = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  /** Resolves once a tab that isn't in `before` is open on `machine`: herdr's `run` says nothing of a start that fails. */
  async opened(cx, machine, before) {
    for (const until = Date.now() + OPEN_WAIT; Date.now() < until; await cx.sleep(100))
      if (tabsOn(machine, spaces()).some(id => !before.has(id))) return;
    throw new Error("The session hasn't opened. Your message is still here: check it didn't open late before starting it again.");
  }

  /** Empties the box of the message that started, keeping it as the last one and leaving anything typed since. */
  started(typed, attached) {
    if (typed.trim() || attached.length) storeDraft(LAST, { text: typed.trim(), attachments: attached });
    if (this.input.value() === typed) this.input.set_value("");
    this.attachments = this.attachments.filter(a => !attached.includes(a));
    this.saveDraft();
  }

  /** The name a machine goes by here: its own, or this computer's label. */
  machineName(name) {
    return name ?? shared("machine.local-label") ?? "This computer";
  }

  /**
   * A pill that opens a menu below it: `face` is what it shows (an icon and a label), `items` the menu's rows, each
   * { id, glyph, label, on, enabled, tip, action }. Only one of Home's menus is open at a time, `this.open` naming it.
   */
  pill(t, id, face, items, { bordered = false, tip = null, enabled = true, square = false } = {}) {
    const open = this.open === id;
    const trigger = h_flex().id(`home-${id}`).h(bordered ? 26 : 28).px(bordered ? 9 : 8).gap(7).flex_none().items_center().rounded(7)
      .when(square, el => el.w(28).px(0).justify_center().border_1().border_color(t.border))
      .text_size(bordered ? 11 : 12).text_color(open ? t.foreground : enabled ? t.muted : t.dim)
      .when(bordered, el => el.border_1().border_color(t.border).bg(`${t.surface.slice(0, 7)}e6`))
      .when(open, el => el.bg(t.hover))
      .when(enabled, el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)))
      .when(Boolean(tip), el => el.tooltip(tip))
      .children(face)
      .when(enabled && !square, el => el.child(svg(`${ICONS}/chevron-down.svg`).size(11).flex_none().text_color(t.dim)));
    if (!enabled) return trigger;
    const row = item => h_flex().id(`home-${id}-${item.id}`).h(30).px(8).gap(9).items_center().rounded(6)
      .text_size(12.5).text_color(item.enabled === false ? t.dim : t.foreground)
      .when(item.enabled !== false, el => el.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((e, cx) => { this.open = null; item.action(e, cx); cx.notify(); }))
      .when(Boolean(item.tip), el => el.tooltip(item.tip))
      .child(item.glyph ?? div().w(13).flex_none())
      .child(div().flex_1().min_w(0).truncate().child(item.label))
      .when(Boolean(item.on), el => el.child(svg(`${ICONS}/check.svg`).size(12).flex_none().text_color(t.accent)));
    return Popover.new(`home-${id}-menu`).open(open)
      .on_open_change((now, cx) => { this.open = now ? id : this.open === id ? null : this.open; cx.notify(); })
      .trigger(trigger)
      .content(v_flex().w(240).mt(4).p(5).gap(1).rounded(9).border_1().border_color(t.border).bg(t.popover ?? t.raised).shadow_md()
        .children(items.map(item => item.divider ? div().h(1).my(4).mx(4).bg(t.border) : row(item))));
  }

  /** The card and the chips under it, without a background: the host lays them out. */
  render(cx) {
    this.followDraft(cx);
    const t = theme();
    const full = this.form === "full";
    const icon = (name, color = t.dim) => svg(`${ICONS}/${name}.svg`).size(13).flex_none().text_color(color);
    const agentIcon = a => programIcon(a, 13, t.muted) ?? svg("icons/shell.svg").size(13).flex_none().text_color(t.dim);
    const folders = this.folders();
    const folder = this.folder ?? folders[0] ?? null;
    const target = machines().find(m => m.name === this.machine);
    const reachable = target?.layout !== "unavailable";
    const ready = reachable && !this.loading && !this.starting;
    const local = this.machine === null;
    const agent = this.agents.find(a => a.name === this.agent) ?? null;

    const agentItems = [
      ...this.agents.map(a => ({ id: a.key ?? a.name, glyph: agentIcon(a), label: a.name, on: a.name === this.agent,
        action: (_e, cx) => { if (this.agent === TERMINAL) this.input.focus(); this.chosen = agentRef(a); this.agent = a.name; this.typed(cx); } })),
      { id: "terminal", glyph: svg("icons/shell.svg").size(13).flex_none().text_color(t.dim), label: TERMINAL, on: this.agent === TERMINAL,
        tip: "A plain terminal: no agent, and the text isn't sent", action: () => { this.chosen = TERMINAL; this.agent = TERMINAL; } },
    ];
    const agentPill = this.pill(t, "agent",
      [agentIcon(agent), div().child(this.loading ? "Checking…" : this.agent ?? TERMINAL)], agentItems,
      { tip: this.failed ? "Could not check installed agents" : "The agent the session starts with" });

    const machineItems = machines().filter(m => !m.temporary).map(m => {
      const up = m.layout !== "unavailable";
      return { id: m.name ?? "local", glyph: icon(m.name ? "server" : "laptop"), label: this.machineName(m.name),
        on: this.machine === (m.name ?? null), enabled: up, tip: up ? null : "Not connected",
        action: (_e, cx) => this.reset(cx, m.name ?? null, null, { keepAgent: true }) };
    });
    const machinePill = this.pill(t, "machine",
      [icon(local ? "laptop" : "server"), div().child(this.machineName(this.machine))], machineItems,
      { bordered: true, enabled: full, tip: full ? "Where the session starts" : null });

    const folderItems = [
      ...folders.slice(0, 8).map((f, i) => ({ id: `f${i}`, glyph: icon("folder"), label: folderName(f) || "~", on: f === folder, tip: f,
        action: () => { this.folder = f; } })),
      ...(folders.length ? [{ divider: true }] : []),
      { id: "pick", glyph: icon("plus"), label: "Choose…", enabled: local,
        tip: local ? "Pick a folder on this computer" : "The folder picker sees only this computer",
        action: (_e, cx) => pickFolder({ prompt: "Where should the agent start?" }).then(f => {
          if (!f) return;
          this.picked = [f, ...this.picked.filter(g => g !== f)];
          this.folder = f;
          cx.notify();
        }).catch(() => {}) },
    ];
    const folderPill = this.pill(t, "folder",
      [icon("folder"), div().max_w(220).truncate().child(folder ? folderName(folder) || "~" : "home folder")], folderItems,
      { bordered: true, enabled: this.form !== "space", tip: folder ?? "The machine's home folder" });

    const active = spaces().find(s => s.active);
    const worktrees = Boolean(active) && (active.machine ?? null) === this.machine;
    const worktree = action => openOverlay({ mod: "worktree", kind: "dialog", width: action === "new" ? 460 : 560, height: action === "new" ? 280 : 480,
      props: { space: active?.id, folder: panes().find(p => p.focused)?.cwd, action } });
    const plus = this.pill(t, "more", [icon("plus", t.muted)], [
      { id: "new-worktree", glyph: icon("branch"), label: "New worktree…", enabled: worktrees, action: () => worktree("new"),
        tip: worktrees ? null : "Worktrees are made from the active space" },
      { id: "open-worktree", glyph: icon("branch"), label: "Open worktree…", enabled: worktrees, action: () => worktree("open"),
        tip: worktrees ? null : "Worktrees are made from the active space" },
    ], { tip: "More ways to start", square: true });

    const heading = full ? "What should we work on?" : `New session on ${this.machineName(this.machine)}`;
    const send = div().id("home-send").size(30).flex_none().flex().items_center().justify_center().rounded_full()
      .bg(ready ? t.accent : t.raised)
      .when(ready, el => el.cursor_pointer().hover(s => s.opacity(0.88)).on_click((_e, cx) => this.start(cx)))
      .tooltip(!reachable ? "This machine isn't connected" : this.starting ? "Starting…" : this.agent === TERMINAL ? "Open a terminal (Enter)" : "Start the session (Enter)")
      .child(svg(`${ICONS}/arrow-up.svg`).size(15).text_color(ready ? t.accent_foreground : t.dim));

    const menu = this.agent === TERMINAL ? null : this.menu.render(t, this.menuAgent(), full);
    return v_flex().w_full().items_center()
      .child(div().w_full().text_center().text_size(full ? 34 : 17).text_color(t.foreground)
        .when(full, el => el.font_normal()).when(!full, el => el.font_semibold()).child(heading))
      .child(v_flex().id("home-card").relative().w_full().max_w(680).mt(full ? 30 : 16).rounded(10).border_1().border_color(t.border)
        .bg(`${t.surface.slice(0, 7)}f2`).shadow_lg()
        .child(this.agent === TERMINAL
          ? div().w_full().h(74).px(16).pt(15).text_size(13).text_color(t.dim)
            .child("A plain terminal opens: there's no agent to send a message to")
          : v_flex().w_full().min_h(74).px(16).pt(11)
            .when(this.attachments.length > 0, el => el.child(this.attachmentStrip(t)))
            .child(this.field(t, 13)))
        .child(h_flex().w_full().px(12).pt(4).pb(12).gap(8).items_center()
          .child(plus)
          .child(agentPill)
          .child(div().flex_1())
          .child(send))
        .when(Boolean(menu) && full, el => el.child(menu)))
      .when(Boolean(menu) && !full, el => el.child(menu))
      .when(Boolean(this.starting || this.note), el => el.child(div().w_full().max_w(680).mt(10).px(4).text_size(12)
        .text_color(this.starting ? t.muted : t.blocked)
        .child(this.starting ? "Starting the session…" : this.note)))
      .child(h_flex().mt(14).gap(8).items_center().justify_center()
        .child(machinePill)
        .child(folderPill));
  }
}
