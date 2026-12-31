import { View, div, image, svg } from "gpui-kit";
import { set_theme, v_flex, h_flex, Popup } from "gpui-base";
import { panes, focused, props, hc, shared, setShared, appHome, openOverlay, closeOverlay, run, layout, spaces, terminals, window as appWindow } from "herdr";
import { theme } from "./chat-theme.js";
import { refreshHarnessLooks } from "./harness-looks.js";
import { exists } from "fs/promises";
import { switchTo, showView, shownView, adoptView, preferredView, sessionOf, chatKey, chatOn } from "./common.js";
import { target, agentTargets, subAgentTargets, inputBox, interruptAgent, sendMessage, pressKeys, readScreen } from "./terminal.js";
import { sessionTitle } from "./session-title.js";
import { stepText, withoutRetracted } from "./model/transcript.js";
import { runsWith, tokens } from "./model/runs-with.js";
import { lineMeta, screenMeta, screenValue, sessionLine } from "./model/session-line.js";
import { PENDING_MS, startPending, withPending } from "./model/pending.js";
import { compactingActive, reconcileCompacting, screenCompactEnded, screenCompacting, startCompacting } from "./model/compact.js";
import { workingLine } from "./model/session.js";
import { row, TOOL_BUTTON, TOOL_GAP } from "./ui/rows.js";
import { packCopyRow, fileChipInLines } from "./copy-row.js";
import { COLUMN, programIcon, paneButtons, statusBadge, viewToggle, clock, icon, bottomFade } from "./ui/primitives.js";
import { diagramFor, peekDiagram, renderQueuedDiagrams, hasQueuedDiagrams } from "./diagrams.js";
import { copyDiagramImage } from "./diagram-copy.js";
import { canMirror } from "./harnesses/index.js";
import { isHeader, terminalHeader } from "./header.js";
import { designPx, zoomProbe } from "./measure.js";
import { columnMetrics, packLines, pillWidth, MIN_PANE_WIDTH, WIDTH_SETTLE_PX } from "./column.js";
import { chatRows, visibleRows } from "./chat-rows.js";
import { GLIDE_KEYS } from "./keys.js";
import { ChatList } from "./components/chat-list.js";
import { QuestionCard } from "./components/question-card.js";
import { Composer } from "./components/composer.js";
import { SessionReader } from "./components/session-reader.js";
import { isDiagramViewer, openDiagram, DiagramViewer } from "./components/diagram-viewer.js";
import { backdropImage } from "./backdrop-image.js";
import { NO_BACKDROP, nextBackdrop, backdropScene } from "./backdrop-scenes.js";
import { noticeTerminals } from "./opened.js";
import { contextText, healthFill } from "./context-bar.js";
import { fileLink } from "./model/links.js";
import { Home } from "./home.js";
import { CHAT_KEYS, HOME_SHOWN, HOME_WHERE, showWork } from "./open-home.js";
import { homeStart } from "./home-plan.js";
import { overlay, rangeColor } from "./tones.js";
import { CHAT_FONT_KEY, chatFont } from "./chat-font.js";
import { orb, orbsOn, workState } from "./orbs.js";
import { readThemeArt } from "./theme-art.js";
import { homeLogo, orbLogo } from "./logo.js";
import { pulsed, ring } from "./working.js";
import { SAFETY_MS, TICK_MS, Waker, glanceSignature, idOf, nextTick, targetFact, tickDue, tickSignature } from "./wake.js";

function inputHighlight(cx) {
  const t = theme(), th = cx.theme();
  const want = overlay(t.foreground.slice(0, 7), t.background.slice(0, 7), 0.16).toLowerCase();
  const see = overlay(t.accent.slice(0, 7), t.background.slice(0, 7), 0.30).toLowerCase();
  if (th.colors.accent.slice(0, 7).toLowerCase() === want.slice(0, 7) && th.colors.selection.slice(0, 7).toLowerCase() === see.slice(0, 7)
    && th.colors.accent_foreground.slice(0, 7).toLowerCase() === t.foreground.slice(0, 7).toLowerCase()) return;
  set_theme({ appearance: "dark", tokens: { colors: { ...th.colors, accent: want, accent_foreground: t.foreground, selection: see }, spacing: th.spacing, radius: th.radius } });
}

const BACKDROP_SCENE = "herdr-chat.backdrop";

/** How much room beside the reply's column the background button needs, so it shows in a conversation only beside it. */
const BUTTON_ROOM = 150;

/** How often a conversation without messages has its screen read for what the line under the box lacks (meta), in ms. */
const START_READ = 3000;

/**
 * How often the chat glances at the focus, the Chat/Terminal stack and the mode, in ms. Herdr renders the chat only
 * while it's on screen, so with Terminal shown (or the stack just switched to it) nothing else would notice a tab
 * switch to show its session's view (applyView), or a switch to Terminal to adopt and mirror the draft into the agent's
 * box (noticeStack, mirrorOnSwitch). A glance reads only those, and runs the tick when they changed.
 */
const GLANCE_MS = 250;

/** How often the chat checks harness-looks.json for edits, in ms. */
const LOOKS_POLL_MS = 1000;

/** The tab shown now, the active space's active tab, or null with no space open. */
const shownTab = () => spaces().find(s => s.active)?.tabs?.find(t => t.active)?.id ?? null;

/** `el` in the chat's own font when one is chosen (chat-font.js): the conversation, Home and the + dialog. */
function inChatFont(el) {
  const font = chatFont(shared(CHAT_FONT_KEY));
  return font ? el.font_family(font) : el;
}

export default class HerdrChat extends View {
  init(_props, cx) {
    try { this.initInner(cx); }
    catch (e) { this.initError = String(e?.stack ?? e); }
  }

  initInner(cx) {
    if (isHeader(props())) { this.asHeader = true; this.hovered = false; return; }
    if (isDiagramViewer(props())) { this.diagram = new DiagramViewer(cx); return; }
    if (props()?.role === "home") { this.initHome(cx); return; }
    if (props()?.role === "new") { this.initNew(cx); return; }
    this.list = new ChatList();
    this.reader = new SessionReader(this);
    this.card = new QuestionCard(this);
    this.composer = new Composer(this, cx);
    this.width = 900; this.zoom = 1; this.rootPx = 0; this.rootPy = 0;
    this.keys = cx.focus_handle();
    this.hasBackdrop = Boolean(props()?.backdrop);
    this.visit = shared("herdr-chat.visit");
    this.waker = new Waker(cx => this.tick(cx));
    this.refresh(cx);
    this.watchLooks(cx);
    cx.timer.every(SAFETY_MS, cx => this.tick(cx));
    cx.timer.every(GLANCE_MS, cx => this.glance(cx));
  }

  /** What a glance compares: the focus, which of Chat and Terminal the stack shows, the mode, a visit and CHAT_KEYS. */
  glanceSig() {
    return glanceSignature(focused(), shownView(), [shared("herdr-chat.mode"), shared("herdr-chat.visit"), shared(CHAT_KEYS)]);
  }

  /** Applies edits to harness-looks.json without a restart: the theme, reply box and tick refresh when it changes. */
  watchLooks(cx) {
    const refresh = () => refreshHarnessLooks().then(changed => {
      if (!changed) return;
      this.wake(cx);
      cx.notify();
    });
    refresh();
    cx.timer.every(LOOKS_POLL_MS, refresh);
  }

  /** Runs the tick when what glanceSig reads changed since the last tick or glance; nothing while the window is hidden. */
  glance(cx) {
    if (appWindow()?.visible === false) return;
    const sig = this.glanceSig();
    if (sig !== this.glanced) { this.glanced = sig; this.wake(cx); }
  }

  /**
   * The chat's checks: what changed in herdr (terminals, the focus, the Chat/Terminal stack, the agents) acted on, and
   * what was waiting done (reads due, a scroll to land, queued messages, diagrams to draw). Each check compares with
   * what it last saw, so running it more often than needed changes nothing. It runs when scheduleTick sees its inputs
   * change, when a deadline it set falls due, when something asks (wake), and on the safety net; then it schedules the
   * next deadline.
   */
  tick(cx) {
    try {
      noticeTerminals();
      this.leaveSub();
      this.applyView();
      this.noticeStack();
      this.composer.mirrorOnSwitch(cx);
      this.composer.drainQueue(cx);
      const t = target();
      const inChat = shared("herdr-chat.mode") === "chat";
      let switched = false;
      if (chatKey(t) !== this.key || (inChat && this.reader.needsFirstRead) || this.composer.pendingDraft) switched = this.refresh(cx, inChat);
      this.reader.noticeAgents(cx);
      if (!inChat) return;
      this.composer.previewsFor(t, this.reader.session.messages, cx);
      this.composer.menu.warm(t, this.reader.session.path, cx, this.reader.reading === this.key);
      if (t) this.card.showPreview(cx, t);
      this.noticeVisit(cx, switched);
      const cue = this.reader.readCue();
      if (cue !== this.shownCue) { this.shownCue = cue; cx.notify(); }
      this.markSeen(t, cx);
      if (hasQueuedDiagrams() && !this.drawingDiagram) {
        this.drawingDiagram = true;
        cx.spawn(async cx => {
          try { if (await renderQueuedDiagrams(12)) cx.notify(); }
          finally { this.drawingDiagram = false; if (hasQueuedDiagrams()) this.wake(cx, Date.now() + TICK_MS); }
        });
      }
      this.list.tick(cx);
    } finally {
      this.glanced = this.glanceSig();
      const now = Date.now();
      this.waker.at(cx, nextTick(now, this.deadlines(now)), now);
      inputHighlight(cx);
    }
  }

  /** Asks for the tick by `at` (an ms timestamp; now when not given): for work that ends outside it, such as a read. */
  wake(cx, at = Date.now()) {
    this.waker?.at(cx, at);
  }

  /** When the tick next has something to do, as ms timestamps from each part (their wakeAt). */
  deadlines(now) {
    const t = target();
    const times = [...this.reader.wakeAt(now), ...this.composer.wakeAt(t, now)];
    if (shared("herdr-chat.mode") === "chat") times.push(this.list.wakeAt(now));
    return times;
  }

  /**
   * Called at the end of each render, with what it drew for (`active`): the tick runs at once when anything it reads
   * changed since the last render (tickSignature), or a check it makes is owed (a session to read for the first time,
   * a draft to swap in, new messages to scan, the read cue to redraw); TICK_MS on when diagrams wait to be drawn
   * (tickDue); else by its next deadline.
   * The tick runs in a timer of its own, never inside render, as it sets shared values and runs layout commands.
   */
  scheduleTick(cx, active) {
    const now = Date.now(), mode = shared("herdr-chat.mode");
    let th = null;
    try { th = cx.theme?.(); } catch {}
    const look = theme();
    const sig = tickSignature({
      focus: focused(), view: shownView(), active: appWindow()?.active,
      keys: [mode, shared("herdr-chat.visit"), shared(CHAT_KEYS), shared("herdr-chat.chat"), shared("herdr-chat.default-view")],
      terminals: terminals().map(x => x.address),
      facts: [...agentTargets(), ...subAgentTargets(), active].map(a => targetFact(a, chatKey(a))),
      local: [idOf(this.card.choices), this.isCompacting(active), this.reader.session.path, look.accent, look.surface,
        th?.appearance, th?.colors?.accent, th?.colors?.selection],
    });
    const owed = sig !== this.tickSig || (mode === "chat" && this.reader.needsFirstRead) || Boolean(this.composer.pendingDraft)
      || (mode === "chat" && Boolean(active) && this.composer.sentReady && this.reader.session.messages !== this.composer.scanned)
      || (mode === "chat" && this.reader.readCue() !== this.shownCue);
    const diagrams = mode === "chat" && hasQueuedDiagrams() && !this.drawingDiagram;
    this.tickSig = sig;
    this.waker.at(cx, tickDue({ now, owed, diagrams, deadlines: owed ? [] : this.deadlines(now) }), now);
  }

  /**
   * Looking at a finished agent in Chat counts as seeing it, as showing its terminal does: herdr calls an agent done
   * while its terminal's herdr.seen label is below its turn, and only the terminal's pane being shown raises it.
   */
  markSeen(t, cx) {
    if (!t || t.status !== "done" || !Number.isFinite(t.turn) || appWindow()?.active === false) return;
    const mark = `${t.address}:${t.turn}`;
    if (this.seenMark === mark) return;
    this.seenMark = mark;
    cx.spawn(async cx => {
      const r = await hc(["label", t.address, `herdr.seen=${t.turn}`]).catch(() => null);
      if (r?.code === 0 || this.seenMark !== mark) return;
      this.seenMark = null;
      this.wake(cx, Date.now() + TICK_MS);
    });
  }

  get key() { return this.reader?.key ?? ""; }
  get sessionPath() { return this.reader?.session.path ?? ""; }
  get note() { return this.reader?.session.note ?? ""; }
  set note(text) { if (this.reader) this.reader.session.note = text; }

  /** Switches to the selected agent's session and reads it, and its screen for a question. */
  refresh(cx, inChat = shared("herdr-chat.mode") === "chat") {
    const t = target();
    const key = chatKey(t);
    const changed = key !== this.key;
    if (changed) { this.switchSession(t, key); cx.notify(); }
    const draftSwapped = Boolean(this.composer.pendingDraft);
    if (draftSwapped) { this.composer.swapDraft(this.key, this.composer.pendingDraft.from); this.composer.pendingDraft = null; cx.notify(); }
    const needsRead = this.reader.needsFirstRead;
    if (!inChat) return changed || draftSwapped;
    this.reader.needsFirstRead = false;
    if (!t) return changed || draftSwapped;
    if (needsRead) this.reader.read(cx);
    else if (!t.remote && this.reader.session.path) this.reader.watch(cx, this.reader.session.path);
    if (needsRead || changed) {
      this.card.read(cx, t);
      if (t.status === "working" || this.compacting?.key === key) this.checkScreenCompact(cx, t);
    }
    return changed || needsRead || draftSwapped;
  }

  /** Shows another session: its draft swapped in once read, the reader on it, the list and card reset. */
  switchSession(t, key) {
    if (!this.composer.pendingDraft) this.composer.pendingDraft = { from: this.key };
    this.reader.switchTo(t, key);
    this.list.reset();
    this.card.clear();
  }

  /**
   * A sub-agent shown in its parent's pane gives the pane back once another tab is shown, so coming back to that tab
   * finds the parent.
   */
  leaveSub() {
    const was = this.subShown, tab = focused()?.tab, pane = target()?.parentPane;
    this.subShown = pane ? { tab, pane } : null;
    if (was && was.tab !== tab) run("terminal.show", { pane: was.pane });
  }

  applyView() {
    const f = focused(), t = target();
    const focus = `${f?.space ?? ""}:${f?.tab ?? ""}:${t ? sessionOf(t) : "-"}`;
    if (focus === this.viewFocus) return;
    this.viewFocus = focus;
    showView(t ? preferredView(sessionOf(t)) : "terminal");
  }

  /**
   * The stack switched by something other than the chat (Alt+Left/Right, the sidebar's terminals): adopt it as the
   * mode. Only on a change, and only when it differs from the mode, so the chat's own switches (which set the mode
   * first) pass.
   */
  noticeStack() {
    const shown = shownView(), was = this.lastStack;
    if (shown === was) return;
    this.lastStack = shown;
    if (was === undefined || !shown) return;
    if (shown === "chat" && !chatOn()) return showView("terminal");
    if (shown === shared("herdr-chat.mode")) return;
    const t = target();
    adoptView(shown, t ? sessionOf(t) : "");
  }

  /** On a switch to Chat: back to the newest message, hidden until it lands if anything changed, and refresh once. */
  noticeVisit(cx, alreadyRead = false) {
    const visit = shared("herdr-chat.visit");
    if (visit === this.visit) return;
    this.visit = visit;
    if (alreadyRead) return;
    this.list.revisit();
    if (cx) {
      this.reader.read(cx);
      const active = target();
      if (active && (active.status === "working" || this.compacting?.key === this.key)) this.checkScreenCompact(cx, active);
    }
  }

  /** Reads the shown session again, resolving once it's read, or after `most` ms. */
  async reread(cx, most) {
    const from = Date.now();
    this.reader.read(cx);
    while (Date.now() - from < most && !this.reader.readSince(from)) await cx.sleep(40);
  }

  /** Stops the working agent (its own stop key, through hc interrupt). */
  stop(cx) {
    const t = target();
    if (!t || t.status !== "working" || this.stopping) return;
    this.dropCompacting(this.key);
    this.stopping = true; cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await interruptAgent(t);
        if (r.outcome === "failed") throw new Error(r.error || `Couldn't stop ${t.label}.`);
        await cx.sleep(600);
        if (canMirror(t.harness)) {
          const box = (await inputBox("read", t)).box;
          const last = [...this.reader.session.messages].reverse().find(m => m.kind === "message");
          if (box && last?.role === "user" && box.trim() === last.text.trim()) this.retracted = { key: this.key, text: last.text };
          if (this.composer.blank()) this.composer.pullDraft(t, sessionOf(t), cx);
        }
      } catch (e) { this.note = String(e?.message ?? e); }
      finally { this.stopping = false; cx.notify(); }
    });
  }

  /** Whether the agent's conversation hasn't started: no log yet, rather than loading or failing. */
  fresh(active) {
    return Boolean(active) && !this.reader.session.path && !this.reader.readError && /hasn't written|Waiting for this/.test(this.note || "");
  }

  /**
   * What the line under the box is drawn from (lineMeta): what the log says, and before it does, the harness's settings
   * for new sessions under what its screen shows, so the chat looks the same before the first message as after it,
   * less what isn't known yet. The screen is read every START_READ ms while the conversation has no messages and is
   * drawn (with `cx`).
   */
  meta(active, cx) {
    const { meta, messages } = this.reader.session, key = this.key;
    if (cx && active && !messages.length && !this.startReading && Date.now() - (this.startReadAt ?? 0) >= START_READ) {
      this.startReading = true;
      this.startReadAt = Date.now();
      cx.timer.after(0, cx => cx.spawn(async cx => {
        try {
          const shown = await readScreen(active, 0).catch(() => null);
          if (this.key === key && shown != null) this.startSeen = { key, meta: screenMeta(active.harness, shown) };
        } finally {
          this.startReading = false;
          cx.notify();
          cx.timer.after(START_READ, cx => { if (this.key === key && !this.reader.session.messages.length) cx.notify(); });
        }
      }));
    }
    return lineMeta(meta, this.startSeen?.key === key ? this.startSeen.meta : null, messages.length > 0);
  }

  /** The empty chat for a conversation that hasn't started: the agent's logo and an invitation to write. */
  welcome(t, active) {
    const logo = programIcon(active.program, 44, t.foreground) ?? image("frame/welcome/herdr.png").size(44).rounded(10).flex_none();
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(12).px(24)
      .child(logo)
      .child(div().text_center().text_size(17).font_semibold().text_color(t.foreground).child("What would you like to build today?"))
      .child(div().max_w(420).text_center().text_size(13).text_color(t.muted).child(`Send a message to start this conversation with ${active.label}.`));
  }

  /** Home's screen (props `{ role: "home" }`): starting work over the backdrop, which the sidebar and tabs leave. */
  initHome(cx) {
    this.home = new Home(cx, { form: "full", onStart: () => showWork(run, layout) });
    this.hasBackdrop = Boolean(props()?.backdrop);
    this.homeStamp = shared(HOME_SHOWN);
    this.homeTab = shownTab();
    readThemeArt(cx);
  }

  /** The tab bar's + dialog (props `{ role: "new" }`, openNew): Home's quick form, on the active space's machine. */
  initNew(cx) {
    const close = () => closeOverlay(props().overlay);
    this.home = new Home(cx, { form: "space", onStart: close, onEscape: close });
    this.asDialog = true;
  }

  /** The + dialog, as tall as what it holds. */
  newDialog(cx) {
    const t = theme();
    return v_flex().id("new-session").w_full().bg(t.background).text_color(t.foreground).px(24).pt(20).pb(16)
      .on_drop((e, cx) => this.home.dropFiles(e.paths ?? [], cx))
      .child(this.home.render(cx));
  }

  /**
   * Home's screen: the box and its choices centred over the backdrop. Asked for again (HOME_SHOWN), it starts over where
   * it was asked to (HOME_WHERE: a machine's or an agent's menu, its folder chosen), else on the active space's
   * machine; when another tab is shown meanwhile (a key, a toast, a session it started), it gives the work area back.
   * Above the heading is the theme's logo, large (homeLogo), or a shaping orb where that is an orb.
   */
  homeScreen(cx) {
    const t = theme();
    const stamp = shared(HOME_SHOWN), tab = shownTab();
    if (stamp !== this.homeStamp) {
      this.homeStamp = stamp;
      this.homeTab = tab;
      const start = homeStart(shared(HOME_WHERE), stamp);
      this.home.reset(cx, start ? start.machine : spaces().find(s => s.active)?.machine ?? null, start?.folder ?? null);
    }
    if (tab && tab !== this.homeTab) { this.homeTab = tab; showWork(run, layout); }
    const backdrop = this.hasBackdrop && shared("herdr-chat.animation") === true;
    return v_flex().id("home-root").relative().size_full().min_h(0).rounded(10).border_1().border_color(t.border).overflow_hidden()
      .bg(t.background).text_color(t.foreground)
      .on_drop((e, cx) => this.home.dropFiles(e.paths ?? [], cx))
      .when(backdrop, el => el.child(backdropImage(shared(BACKDROP_SCENE))))
      .child(v_flex().size_full().items_center().justify_center().px(32).pb(32)
        .child(div().flex_none().mb(18).child(orbLogo(t) ? orb("agent-chat", "shaping", 64) : homeLogo(t)))
        .child(div().w_full().max_w(760).child(this.home.render(cx))))
      .when(this.hasBackdrop, el => el.child(this.backdropButton(t)));
  }

  /**
   * The background's name (a scene's, or No background), at the bottom right over it; a click shows the next
   * (nextBackdrop: each scene, then none, as Settings offers). On Home and every chat, in a conversation only while
   * the window leaves it room beside the reply's column. Drawn after the page's content, which would take its clicks.
   */
  backdropButton(t) {
    const on = shared("herdr-chat.animation") === true;
    return h_flex().id("backdrop-scene").absolute().bottom(12).right(14).h(26).px(10).gap(6).items_center().rounded(13)
      .border_1().border_color(t.border).bg(t.background).cursor_pointer()
      .text_size(11.5).text_color(t.muted).hover(s => s.text_color(t.foreground).bg(t.hover))
      .tooltip("Next background")
      .on_click((_e, cx) => {
        const next = nextBackdrop(on, backdropScene(shared(BACKDROP_SCENE)).id);
        setShared("herdr-chat.animation", next.on);
        setShared(BACKDROP_SCENE, next.id);
        cx.notify();
      })
      .child(icon("layers", 12, t.dim))
      .child(on ? backdropScene(shared(BACKDROP_SCENE)).label : NO_BACKDROP.label);
  }

  /** A character typed after a click in the conversation, which holds the keyboard then, goes on in the reply box. */
  typeInBox(e) {
    const { control, alt, platform } = e.modifiers;
    if (control || alt || platform || !e.key_char || e.key_char < " ") return;
    this.composer.input.focus();
    this.composer.input.replace(e.key_char);
  }

  /** An agent's name as the sidebar has it, or "". */
  titleOf(a) {
    return shared("agents.titles")?.[a?.address] ?? "";
  }

  /** Ahead of a sub-agent's title, the name of the agent in `pane` that it's under: a click goes back to it. */
  parentLink(t, pane) {
    const parent = agentTargets().find(a => a.pane === pane);
    return h_flex().id("chat-parent").h(24).px(6).gap(4).flex_none().max_w(260).items_center().rounded(6).cursor_pointer()
      .text_size(13).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Back to the agent that started it")
      .on_click(() => run("terminal.show", { pane }))
      .child(div().min_w(0).truncate().child(this.titleOf(parent) || sessionTitle(parent) || parent?.label || "Back"))
      .child(icon("chevron-right", 12, t.dim));
  }

  header(t, active) {
    const glyph = programIcon(active?.program, 15, t.muted), badge = statusBadge(t, active?.status);
    const pane = active?.pane, zoomed = Boolean(pane && panes().find(p => p.pane === pane)?.zoomed);
    return h_flex().id("chat-header").h(42).px(14).gap(9).items_center().flex_none()
      .on_hover((hovered, cx) => { if (this.headerHovered !== hovered) { this.headerHovered = hovered; cx.notify(); } })
      .when(Boolean(active?.parentPane), el => el.child(this.parentLink(t, active.parentPane)))
      .when(Boolean(glyph), el => el.child(glyph))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child((active?.parentPane && this.titleOf(active)) || sessionTitle(active) || this.reader.session.meta?.title || this.titleOf(active) || active?.label || ""))
      .when(Boolean(this.headerHovered && pane), el => el.children(paneButtons(t, pane, zoomed, "chat")))
      .when(Boolean(badge), el => el.child(badge))
      .when(chatOn(), el => el.child(viewToggle(t, "chat", "view", () => {}, cx => { switchTo("terminal", active ? sessionOf(active) : ""); this.wake(cx); })));
  }

  /**
   * The line over the reply box, set like the line under it (the footer's 11.5 px in a 24 px row: the spark or dot
   * centred where the model's 12 px icon is, 10 px in, and the text 5 px after it, where the model's name starts): what
   * the agent is doing, a machine that isn't answering, or reading new messages. In Monochrome the spark is the
   * agent's orb, the one it wears in the sidebar (orbs.js), in a 20 px slot centred where the spark is, with more room
   * before the text. The text pulses (working.js) over `background`, null when the backdrop moves behind it.
   */
  status(t, active, background) {
    const card = this.card.render(t, active);
    if (card) return card;
    const cue = this.reader.readCue();
    if (cue === "silent") {
      const who = active?.machine ? `${active.machine} isn't answering` : "Couldn't read new messages";
      return h_flex().w_full().max_w(COLUMN).h(24).pl(10).gap(5).items_center()
        .child(div().size(6).mx(3).rounded(3).flex_none().bg(t.blocked ?? t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted)
          .child(this.reader.session.readAt ? `${who} · messages as of ${clock(this.reader.session.readAt)}` : who))
        .child(div().id("read-retry").px(10).h(24).flex().items_center().rounded(12).cursor_pointer()
          .border_1().border_color(t.border).text_size(12.5).text_color(t.foreground).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => this.reader.retry(cx)).child("Retry"));
    }
    const compacting = this.isCompacting(active);
    const busy = active?.status === "working" || compacting;
    if (busy) {
      const marker = orbsOn(t) ? orb("agent-chat", workState(active.address)) : null;
      const workingText = workingLine({
        reported: active?.activity,
        meta: this.reader?.session?.meta,
        messages: this.reader?.session?.messages,
        harness: active?.harness,
        working: active?.status === "working",
        compacting,
      }) ?? "Working…";
      return h_flex().w_full().max_w(COLUMN).h(24).pl(marker ? 6 : 10).gap(marker ? 9 : 5).items_center()
        .child(marker ? div().w(20).h(20).flex_none().flex().items_center().justify_center().child(marker)
          : div().w(12).flex_none().flex().justify_center().text_size(13).text_color(t.accent).child("✶"))
        .child(pulsed("agent-chat", div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted)
          .child(workingText + (cue === "checking" ? " · checking for new messages" : "")), background));
    }
    if (cue === "checking") return h_flex().w_full().max_w(COLUMN).h(24).pl(10).gap(5).items_center()
      .child(div().size(6).mx(3).rounded(3).flex_none().bg(t.accent))
      .child(pulsed("agent-chat", div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted)
        .child("Checking for new messages…"), background));
    return null;
  }

  /** Grey stand-ins and a loading ring while the conversation is read for the first time. */
  placeholder(t) {
    const line = (w, op) => div().h(12).w(w).rounded(6).bg(t.raised).opacity(op);
    return v_flex().flex_1().min_h(0).justify_end().items_center().px(24).pb(8)
      .child(div().mb(12).child(ring("agent-chat", t.working, 16, () => svg("mods/agent-chat/icons/spinner-tight.svg"))))
      .child(v_flex().w_full().max_w(COLUMN).gap(22)
        .child(h_flex().w_full().justify_end().child(div().h(44).w(260).rounded(18).bg(t.raised)))
        .child(v_flex().w_full().gap(10).child(line(520, 1)).child(line(460, 1)).child(line(300, 1)))
        .child(h_flex().w_full().justify_end().child(div().h(44).w(180).rounded(18).bg(t.raised)))
        .child(v_flex().w_full().gap(10).child(line(480, 1)).child(line(380, 1))));
  }

  render(cx) {
    if (this.initError) return div().p(20).text_color(theme().blocked).child(`herdr-chat init error: ${this.initError}`);
    try { return this.renderInner(cx); }
    catch (e) { return div().p(20).text_color(theme().blocked).child(`herdr-chat render error: ${e?.stack ?? e}`); }
  }

  /**
   * Presses the harness's key for the next mode or effort (switching.nextMode / nextEffort), then reads the new one off
   * the screen (switching.screenMode / screenEffort: a pattern whose first group is the value, `names` for its display
   * name, `none` for when it isn't shown). The log records these only with a message, so the screen is what's current.
   */
  cycle(what, active, logged, cx) {
    const key = this.key, sw = active.harness.switching, read = what === "mode" ? sw.screenMode : sw.screenEffort;
    this.screenSeen ??= {};
    cx.spawn(async cx => {
      await pressKeys(active, what === "mode" ? sw.nextMode : sw.nextEffort);
      if (!read) return;
      const waits = [200, 400, 800];
      for (const [i, wait] of waits.entries()) {
        await new Promise(done => cx.timer.after(wait, () => done()));
        const text = screenValue(read, (await readScreen(active, 0)) ?? "", i === waits.length - 1);
        if (text) { this.screenSeen[what] = { key, logged, text }; cx.notify(); return; }
      }
    });
  }

  /** What the screen showed after a click, for core's sessionLine ({ effort, mode }: { logged, text }), this chat's only. */
  seen() {
    const s = this.screenSeen ?? {}, mine = x => (x && x.key === this.key ? { logged: x.logged, text: x.text } : undefined);
    return { effort: mine(s.effort), mode: mine(s.mode) };
  }

  /** The mode or effort read off the screen after a click, while the log still has what it had then. */
  seenOnScreen(what, logged) {
    const s = this.screenSeen?.[what];
    return s && s.key === this.key && s.logged === logged ? s.text : null;
  }

  /** Tracks a compaction command sent from the chat until the log records it, it's stopped, or its turn ends. */
  startCompacting(key) {
    this.compacting = startCompacting(this.reader.session.messages, { key, seenWorking: false, seenScreen: false });
    this.list.follow();
  }

  /** Drops an in-flight compaction marker (send failed, stopped, or a new regular message took over). */
  dropCompacting(key) {
    if (this.compacting?.key === key) this.compacting = null;
    if (this.screenCompact?.key === key) this.screenCompact = { key, on: false };
  }

  /** Whether the shown session is compacting now: reported by its log, sent from here, or spotted on its screen. */
  isCompacting(active) {
    if (!active || chatKey(active) !== this.key) return false;
    if (this.reader?.session?.meta?.compacting) return true;
    if (this.compacting?.key === this.key) {
      if (active.status === "working") this.compacting.seenWorking = true;
      else if (this.compacting.seenWorking) { this.compacting = null; }
      if (this.compacting && compactingActive(this.compacting, this.reader.session.messages)) return true;
      this.compacting = null;
    }
    return Boolean(this.screenCompact?.key === this.key && this.screenCompact.on);
  }

  /**
   * Checks the terminal's last lines for a live compaction message (a `/compact` or auto-compact started in the
   * terminal), re-checking while it stays on and clearing/reading as soon as it finishes or is cancelled.
   */
  checkScreenCompact(cx, active = target()) {
    if (!active || !cx) return;
    const key = chatKey(active);
    if (key !== this.key || this.compactChecking === key) return;
    this.compactChecking = key;
    cx.spawn(async cx => {
      let on = false;
      try {
        const shown = await readScreen(active, 12).catch(() => null);
        if (this.key !== key) return;
        const was = Boolean(this.screenCompact?.key === key && this.screenCompact.on);
        on = screenCompacting(shown ?? "");
        const ended = screenCompactEnded(shown ?? "");
        this.screenCompact = { key, on };
        let changed = on !== was;
        if (this.compacting?.key === key) {
          const next = reconcileCompacting(this.compacting, { on, ended, working: active.status === "working" });
          if (next !== this.compacting) { this.compacting = next; changed = true; }
        }
        if (changed) cx.notify();
        if ((was && !on) || ended) this.reader.read(cx);
      } finally {
        if (this.compactChecking === key) this.compactChecking = null;
      }
      if ((on || this.compacting?.key === key) && this.key === key) cx.timer.after(2000, cx => this.checkScreenCompact(cx));
    });
  }

  /** The message just sent from the chat, shown at once until the log has it (withPending). */
  showPending(key, text) {
    this.pending = startPending(this.reader.session.messages, text, { key });
    this.list.follow();
  }

  /** The send failed: the message goes back to the box, so it leaves the conversation. */
  dropPending(key, text) {
    if (this.pending?.key === key && this.pending.text === text) this.pending = null;
  }

  /**
   * The messages with the one just sent from the chat at the end, drawn as the person's message, until the log has a
   * newer message of theirs than it had at sending (or a minute passes). The same array while nothing changes, so the
   * rows built from it are reused.
   */
  withPending(messages) {
    const p = this.pending;
    if (!p || p.key !== this.key) return messages;
    const c = this.pendingRows;
    if (c?.messages === messages && c.pending === p && Date.now() - p.at <= PENDING_MS) return c.rows;
    const { rows, done } = withPending(messages, p);
    if (done) { this.pending = null; return messages; }
    this.pendingRows = { messages, pending: p, rows };
    return rows;
  }

  /** Where the reply's column starts (design px across the list), for placing a click on a row's buttons. */
  columnLeft() {
    return columnMetrics(this.width, COLUMN).left;
  }

  /**
   * Which of a diagram's two buttons is at `x` (design px across the list): they sit at the left of the reply's column.
   */
  diagramButtonAt(x) {
    if (!Number.isFinite(x)) return null;
    const left = this.columnLeft();
    if (x >= left && x <= left + TOOL_BUTTON) return "image";
    if (x >= left + TOOL_BUTTON + TOOL_GAP && x <= left + 2 * TOOL_BUTTON + TOOL_GAP) return "code";
    return null;
  }

  /**
   * Which of a response's file chips is at `(x, y)` (design px: x across the list, y inside the copy row), accounting
   * for lines wrapped to `inner`.
   */
  fileChipAt(x, y, row, inner) {
    if (!Number.isFinite(x) || !row?.files?.length) return null;
    return fileChipInLines(packCopyRow(row, inner), x - this.columnLeft(), y);
  }

  /** Copy code: the diagram's mermaid source. Copy image: the drawn diagram as a PNG, on the theme's background. */
  diagramTool(key, row, which, cx) {
    if (!which) return;
    const done = mark => { this.copied = mark; cx.notify(); cx.timer.after(1500, cx => { if (this.copied === mark) { this.copied = null; cx.notify(); } }); };
    if (which === "code") { cx.write_to_clipboard(row.text); done(`${key}:code`); return; }
    const d = diagramFor(row.text, theme());
    if (d.state !== "ready") return;
    this.copied = `${key}:image:busy`; cx.notify();
    cx.spawn(async cx => {
      const error = await copyDiagramImage(d, String(theme().background ?? "#000000").slice(0, 7));
      if (error) { this.copied = null; this.note = error; cx.notify(); }
      else done(`${key}:image`);
    });
  }

  /**
   * A trigger with its menu above it (open while this.menu === id): rows of { key, text, note?, on }, picked with a
   * click, closed by a press anywhere else.
   */
  menuButton(t, id, open, trigger, items, onPick, width = 200) {
    return Popup.new(`menu-${id}`, trigger).anchor("bottom_left")
      .when(open, pop => pop.content(v_flex().id(`menu-list-${id}`).w(width).mb(12).p(4).gap(1).rounded(10).border_1().border_color(t.border)
        .bg(t.popover ?? t.raised).shadow_md().text_size(12.5)
        .on_mouse_down_out((_e, cx) => { if (this.menu === id) { this.menu = null; this.menuClosed = { id, at: Date.now() }; cx.notify(); } })
        .children(items.map(item => h_flex().id(`menu-${id}-${item.key}`).h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
          .text_color(item.on ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.menu = null; onPick(item, cx); cx.notify(); })
          .child(div().w(12).flex_none().child(item.on ? icon("check", 12, t.accent) : div()))
          .child(div().flex_1().min_w(0).truncate().child(item.text))
          .when(Boolean(item.note), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.note)))))));
  }

  /**
   * Opens menu `id` from its button, or closes it. Pressing the button while it's open is a press outside the menu,
   * which closes it first; that same press's click then lands here and would open it again, so a menu just closed that
   * way stays shut.
   */
  toggleMenu(id, cx) {
    const justClosed = this.menuClosed?.id === id && Date.now() - this.menuClosed.at < 400;
    this.menuClosed = null;
    this.menu = this.menu === id || justClosed ? null : id;
    cx.notify();
  }

  /**
   * A file chip's link (an agent's `</srv/notes/BACKLOG.md:188>`, or a path in its folder) opens in the Markdown window
   * the Files tab opens, on the agent's machine. Without the markdown-files mod installed it does nothing. Links in the
   * text itself can't be clicked: a virtual list's rows take no handlers.
   */
  openLink(url) {
    const active = target(), file = fileLink(url, active?.cwd);
    if (!file) return;
    exists(`${appHome()}/mods/markdown-files/mod.json`).then(ok => {
      if (ok) openOverlay({ mod: "markdown-files", kind: "window", key: "markdown-files-doc", width: 0.6, height: 0.82,
        props: { file, on: active?.machine ?? null } });
    }).catch(() => {});
  }

  /** Types a switch (/model, /effort) into the agent, as the person would. */
  switchTo(active, line, cx) {
    if (!line) return;
    sendMessage(active, line).catch(e => { this.note = String(e?.message ?? e); cx.notify(); });
  }

  /**
   * First on the line under the message box: the agent's icon and model, as the line's other items; a click lists the
   * models to switch to.
   */
  modelChip(t, active, info) {
    const { look, line } = info ?? {};
    if (!look?.model) return null;
    const { model } = line;
    const canSwitch = model.choices.length > 0;
    const chip = h_flex().id("model-chip").h(22).px(6).gap(5).flex_none().items_center().rounded(6).text_size(11.5).text_color(t.foreground)
      .tooltip(look.model.id)
      .when(canSwitch, el => el.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.toggleMenu("model", cx)))
      .when(Boolean(programIcon(active.program, 12, t.muted)), el => el.child(programIcon(active.program, 12, t.muted)))
      .child(look.model.name)
      .when(canSwitch, el => el.child(icon("chevron-down", 11, t.dim)));
    if (!canSwitch) return chip;
    return this.menuButton(t, "model", this.menu === "model", chip, model.choices, (item, cx) => this.switchTo(active, item.line, cx));
  }

  /**
   * Under the message box: the effort (a menu) and the permission mode (a click moves to the next) at the left, each
   * with its icon; the context at the right: a gauge with the tokens used of the window and a filling bar, or with
   * harns's health bar chosen, a pie of the share left in the bar's color, that share in words ("62% left") and a bar
   * draining as the sidebar's does. The pie is drawn in steps of 5% (pies/, written by scripts/package.py).
   */
  sessionLine(t, active, chip = null, maxWidth = COLUMN, info = null) {
    const { look, line } = info ?? {};
    if (!look || (!chip && !look.effort && !look.mode && !look.context)) return null;
    const item = (id, glyph, text, tip) => h_flex().id(id).h(22).px(6).gap(5).flex_none().items_center().rounded(6).text_size(11.5).text_color(t.muted)
      .tooltip(tip).child(icon(glyph, 12, t.dim)).child(text);
    const sw = active.harness?.switching ?? {};
    const switchEffort = Boolean(line.effort?.choices.length);
    const clickable = el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground));
    const effortText = this.seenOnScreen("effort", look.effort) ?? look.effort;
    const effort = effortText ? item("session-effort", "zap", effortText, sw.nextEffort ? "Effort · click for the next one" : switchEffort ? "Effort · click to change" : "Effort")
      .when(Boolean(sw.nextEffort), el => clickable(el).on_click((_e, cx) => this.cycle("effort", active, look.effort, cx)))
      .when(switchEffort && !sw.nextEffort, el => clickable(el).on_click((_e, cx) => this.toggleMenu("effort", cx))) : null;
    const modeText = this.seenOnScreen("mode", look.mode?.key) ?? look.mode?.text;
    const mode = modeText ? item("session-mode", "shield", modeText, sw.nextMode ? "Mode · click for the next one" : "Mode")
      .when(Boolean(sw.nextMode), el => clickable(el).on_click((_e, cx) => this.cycle("mode", active, look.mode?.key, cx))) : null;
    const c = look.context;
    const health = c?.share == null ? null : healthFill(t, c.share);
    const bar = c?.share == null ? null : health ?? { share: c.share, color: rangeColor(t, c.share / 100) };
    const gaugeText = c ? (health ? contextText(c.share) : c.window ? `${tokens(c.used)} / ${tokens(c.window)}` : tokens(c.used)) : "";
    const gauge = c ? h_flex().id("session-context").h(22).flex_none().gap(6).items_center().text_size(11.5).text_color(t.muted)
      .tooltip(c.window ? `${c.used.toLocaleString()} of ${c.window.toLocaleString()} tokens of context in use` : `${c.used.toLocaleString()} tokens of context in use`)
      .child(health ? svg(`mods/agent-chat/pies/pie-${Math.round(bar.share / 5) * 5}.svg`).size(13).flex_none().text_color(bar.color)
        : icon("gauge", 12, t.dim))
      .child(gaugeText)
      .when(Boolean(bar), el => el.child(div().w(96).h(4).flex_none().rounded_full().bg(t.border)
        .when(bar.share > 0, b => b.child(div().h_full().rounded_full().w(Math.max(2, Math.round(96 * bar.share / 100))).bg(bar.color))))) : null;
    const effortEl = effort && switchEffort && !sw.nextEffort
      ? this.menuButton(t, "effort", this.menu === "effort", effort, line.effort.choices, (picked, cx) => this.switchTo(active, picked.line, cx), 140)
      : effort;
    const entries = [];
    if (chip) entries.push({ el: chip, w: pillWidth(look.model?.name ?? "", line.model?.choices.length ? 46 : 30), gap: 2 });
    if (effortEl) entries.push({ el: effortEl, w: pillWidth(effortText, 30), gap: 2 });
    if (mode) entries.push({ el: mode, w: pillWidth(modeText, 30), gap: 2 });
    if (gauge) entries.push({ el: gauge, w: pillWidth(gaugeText, bar ? 124 : 22), gap: 10, right: true });
    const packed = packLines(entries, Math.max(MIN_PANE_WIDTH, maxWidth - 8));
    if (packed.length === 1) {
      const left = packed[0].filter(e => !e.right), right = packed[0].find(e => e.right);
      return h_flex().w_full().h(24).px(4).items_center()
        .child(h_flex().flex_1().min_w(0).gap(2).items_center().children(left.map(e => e.el)))
        .when(Boolean(right), el => el.child(right.el));
    }
    return v_flex().w_full().px(4).gap(4)
      .children(packed.map((row, ri) => h_flex().id(`session-line-${ri}`).w_full().h(22).items_center()
        .children(row.map(e => (e.gap ? div().flex_none().ml(e.gap).child(e.el) : e.el)))));
  }

  renderInner(cx) {
    if (this.asHeader) return terminalHeader(this);
    if (this.diagram) return this.diagram.render(cx);
    if (this.home) return inChatFont(this.asDialog ? this.newDialog(cx) : this.homeScreen(cx));
    const t = theme();
    const active = target();
    if (chatKey(active) !== this.key) this.switchSession(active, chatKey(active));
    const session = this.reader.session;
    session.digests ??= new Map();
    const shown = withoutRetracted(this.reader.session.messages, this.retracted?.key === this.key ? this.retracted.text : null);
    if (!shown.retracted && this.retracted?.key === this.key) this.retracted = null;
    const baseRows = chatRows(session, this.withPending(shown.rows), active?.status === "working");
    const rows = visibleRows(session, baseRows, this.note, session.digests);
    const empty = rows.length === 0 || (rows.length === 1 && rows[0].kind === "note" && !this.reader.session.messages.length);
    const { pad, inner } = columnMetrics(this.width, COLUMN);
    this.backdropShown = this.hasBackdrop && shared("herdr-chat.animation") === true;
    const { body, measure } = this.list.render(cx, {
      rows, empty, t, inner, pad, zoom: this.zoom, beforeScroll: () => this.noticeVisit(),
      heightKey: m => `${m.key}${this.reader.session.open[m.key] ? ":open" : ""}${m.kind === "diagram" ? `:${peekDiagram(m.text, t).state}` : ""}`,
      waitsFor: m => m.kind === "diagram" && peekDiagram(m.text, t).state === "queued",
      prepare: m => { if (m.kind === "diagram") diagramFor(m.text, t); },
      row: (m, measuring) => row(m, { t, open: this.reader.session.open, width: this.width, inner, sent: this.composer.sent, machine: active?.machine, copied: this.copied, measuring, thoughtSummary: active?.harness?.thoughts === "summary" }),
      onItemClick: (key, cx) => {
        const index = rows.findIndex(r => r.key === key);
        const row = index >= 0 ? rows[index] : null;
        const file = row?.kind === "copy" ? this.fileChipAt(this.list.pointerX, this.list.rowY(index), row, inner) : null;
        if (file) { this.openLink(file.url); return; }
        if (row?.kind === "code" || row?.kind === "copy") {
          cx.write_to_clipboard(row.text);
          this.copied = key; cx.notify();
          cx.timer.after(1500, cx => { if (this.copied === key) { this.copied = null; cx.notify(); } });
          return;
        }
        if (row?.kind === "diagram") {
          const d = diagramFor(row.text, t);
          if (d.state === "ready") openDiagram(d);
          return;
        }
        if (row?.kind === "diagram-tools") { this.diagramTool(key, row, this.diagramButtonAt(this.list.pointerX), cx); return; }
        const opens = row?.kind === "tools" || (row?.kind === "step" && (this.reader.session.open[key] || stepText(row.call, false).more));
        if (opens) { this.reader.session.open[key] = !this.reader.session.open[key]; this.reader.keepOpened(this.key); cx.notify(); }
      },
      canJump: !this.card.showing && active?.status !== "blocked",
      onScroll: cx => this.wake(cx, Date.now() + TICK_MS),
    });
    const status = this.status(t, active, this.backdropShown ? null : t.background);
    const meta = this.meta(active, cx);
    const lineInfo = active ? { look: runsWith(meta, active.harness), line: sessionLine(meta, active.harness, this.seen()) } : null;
    this.scheduleTick(cx, active);
    return inChatFont(v_flex()).id("herdr-chat-root").key_context("HerdrChat").track_focus(this.keys).on_key_down(e => { if (this.keys.is_focused()) this.typeInBox(e); }).relative().size_full().min_h(0).rounded(10).overflow_hidden().border_1().border_color(t.border)
      .bg(t.background).text_color(t.foreground)
      .when(this.backdropShown, el => el.child(backdropImage(shared(BACKDROP_SCENE), !empty, designPx(this.rootPx, this.zoom), designPx(this.rootPy, this.zoom))))
      .when(this.backdropShown, el => el.child(bottomFade(t.background)))
      .on_size_change((size, cx) => {
        const resized = this.rootPx !== size.width || this.rootPy !== size.height;
        this.rootPx = size.width; this.rootPy = size.height;
        const w = designPx(size.width, this.zoom);
        if (w >= MIN_PANE_WIDTH && Math.abs(w - this.width) > WIDTH_SETTLE_PX) { this.width = w; cx.notify(); }
        else if (resized) cx.notify();
      })
      .child(zoomProbe((zoom, cx) => { if (Math.abs(zoom - this.zoom) > 0.001) { this.zoom = zoom; if (this.rootPx) this.width = designPx(this.rootPx, zoom); cx.notify(); } }))
      .on_drop((e, cx) => this.composer.dropFiles(e.paths ?? [], cx))
      .on_action("herdr_chat::PageUp", (_e, cx) => this.list.page(-1, cx))
      .on_action("herdr_chat::PageDown", (_e, cx) => this.list.page(1, cx))
      .on_action("herdr_chat::GlideUp", (_e, cx) => this.list.glide(-1, cx))
      .on_action("herdr_chat::GlideDown", (_e, cx) => this.list.glide(1, cx))
      .on_key_up(e => { if (GLIDE_KEYS.includes(e.key)) this.list.endGlide(); })
      .on_modifiers_changed(e => { if (!e.modifiers.control) this.list.endGlide(); })
      .child(this.header(t, active).when(this.backdropShown, el => el.bg(t.background).rounded_t(10)))
      .when(empty && /^Opening/.test(this.note || ""), el => el.child(this.placeholder(t)))
      .when(empty && this.fresh(active), el => el.child(this.welcome(t, active)))
      .when(empty && !/^Opening/.test(this.note || "") && !this.fresh(active), el => el.child(v_flex().flex_1().min_h(0).items_center().justify_center().gap(14).px(24)
        .child(image("frame/welcome/herdr.png").size(64).rounded(14).flex_none())
        .when(/^Finding/.test(this.note || ""), el => el.child(ring("agent-chat", t.working, 16, () => svg("mods/agent-chat/icons/spinner-tight.svg"))))
        .child(div().max_w(420).text_center().text_size(14).text_color(t.muted).child(this.note))))
      .when(!empty, el => el.child(body.on_key_down(e => this.typeInBox(e))))
      .when(Boolean(measure), el => el.child(measure))
      .child(v_flex().w_full().flex_none().items_center().px(pad).pt(12).pb(14).gap(6)
        .when(Boolean(status), el => el.child(status))
        .when(!status, el => el.child(div().w_full().h(24).flex_none()))
        .child(this.composer.render(t, active, this.sessionLine(t, active, this.modelChip(t, active, lineInfo), inner - 40, lineInfo))))
      .when(this.hasBackdrop && (empty || this.columnLeft() >= BUTTON_ROOM), el => el.child(this.backdropButton(t)));
  }

  /** Keeps what's typed in the reply box and the question card when the chat goes, past the pause they'd wait for. */
  close() {
    this.home?.close();
    this.composer?.saveDraft();
    this.card?.saveRows();
  }
}

