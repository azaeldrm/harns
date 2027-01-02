import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, hc } from "herdr";
import { ICONS, sessionOf, chatKey, showView, shownView } from "../common.js";
import { LAST_AGENT, agentRef, sameAgentRef } from "../home-plan.js";
import { pruneOld } from "../platform.js";
import { target, agentTargets, subAgentTargets, sendMessage, pressKeys, inputBox } from "../terminal.js";
import { MessageQueue } from "../model/queue.js";
import { imageStyle, canMirror, withImages, draftPastes, textOfBox, readBack, viaDaemon } from "../harnesses/index.js";
import { savedDraft, storeDraft, keptImages, keptImage, queueStore } from "../draft.js";
import { attachDir, placeAll, keepSent, sentNames, fetchSent, previewName, previewFile, staleSent, dropSent } from "../images.js";
import { COLUMN, icon } from "../ui/primitives.js";
import { CHAT_KEYS } from "../open-home.js";
import { MessageBox } from "./message-box.js";
import { askDaemon } from "./session-reader.js";
import { picksSession, skillToken } from "../model/skills.js";
import { isCompactCommand } from "../model/compact.js";

const SENT_PRUNE_EVERY = 3600000;

/** When a command's effect on the agent's screen is looked at, in ms after the last look, until one opened something. */
const LOOKS = [500, 700, 1200];
/** How often the agent's screen is looked at while what a command opened there is up, in ms. */
const LOOK_AGAIN = 400;
/** How long Chat waits to be shown for the conversation a command may have changed to be read, at most, in ms. */
const READ_WAIT = 4000;
/** How often queued messages are looked at for an agent whose turn ended, while any are queued, in ms. */
const DRAIN_EVERY = 500;

/** Records the target's agent in LAST_AGENT so the next New chat selects it by default. */
function noteUsedAgent(t) {
  const ref = agentRef(t);
  if (ref && !sameAgentRef(shared(LAST_AGENT), ref)) setShared(LAST_AGENT, ref);
}

export class Composer extends MessageBox {
  /**
   * The reply box: one draft per session (text and images), mirrored into the agent's own box, and sending it. `host`
   * is the view: its `sending` lock, `note`, `key`, `list`, `card`, `stop()`, `stopping`, `showPending()` /
   * `dropPending()` for the message just sent, `startCompacting()` / `dropCompacting()` / `checkScreenCompact()` for a
   * compaction command in flight, and `backdropShown` (whether the backdrop is behind the box now).
   */
  constructor(host, cx) {
    super(cx, { placeholder: "Reply…", rows: 1, most: 4 });
    this.host = host;
    this.mirror = null; this.mirrorChain = Promise.resolve();
    this.lastMode = shared("herdr-chat.mode"); this.lastModeSession = "";
    this.pruneCache();
    this.sent = new Set(); this.fetching = new Set();
    cx.spawn(async cx => { for (const n of await sentNames()) this.sent.add(n); this.sentReady = true; await this.pruneSent(); cx.notify(); });
    cx.timer.every(SENT_PRUNE_EVERY, () => { this.pruneSent(); });
    this.queued = new MessageQueue(queueStore);
  }

  /**
   * When the view's tick next has something to do here, as ms timestamps: the keyboard to move to the box once Chat is
   * on screen (mirrorOnSwitch), queued messages to look at every DRAIN_EVERY (drainQueue, which the tick runs), and the
   * skill menu's list to load again while it's open.
   */
  wakeAt(t, now) {
    const times = [];
    if (this.wantsKeys && shownView() !== "terminal") times.push(now);
    if (this.queued.owners().length) times.push(now + DRAIN_EVERY);
    times.push(this.menu.wakeAt(t));
    return times;
  }

  get key() { return this.host.key; }
  get note() { return this.host.note; }
  set note(text) { this.host.note = text; }

  menuAgent() { return target(); }
  escape(cx) { this.host.stop(cx); }

  /**
   * On a switch to Chat or between its sessions, or when asked (CHAT_KEYS), the keyboard goes to the box, once Chat is
   * on screen: one asked for sooner is lost, and leaves the keyboard nowhere. The chat box and the agent's own input box
   * hold the same draft.
   */
  mirrorOnSwitch(cx) {
    const mode = shared("herdr-chat.mode"), t = target();
    const session = t ? sessionOf(t) : "";
    const was = this.lastMode, wasSession = this.lastModeSession, asked = shared(CHAT_KEYS);
    this.lastMode = mode; this.lastModeSession = session;
    if (mode !== "chat") this.wantsKeys = false;
    else {
      const switched = was !== "chat" || session !== wasSession || asked !== this.keysAsked;
      if (switched) this.wantsKeys = true;
      const view = shownView();
      if (this.wantsKeys && ((was === "chat" && view === "chat") || (!switched && view !== "terminal"))) {
        this.wantsKeys = false;
        this.input.focus();
      }
    }
    this.keysAsked = asked;
    if (mode === was || !t || session !== wasSession || !canMirror(t.harness) || this.host.sending || this.host.card.choices) return;
    if (was === "chat" && mode === "terminal") this.pushDraft(t, session, cx);
    else if (was === "terminal" && mode === "chat") this.pullDraft(t, session, cx);
  }

  /** Runs a mirror step after the ones before it, one at a time: a quick switch back waits for the push to finish. */
  queueMirror(cx, step) {
    this.mirrorChain = this.mirrorChain.then(() => new Promise(done => cx.spawn(async cx => {
      try { await step(cx); } catch {} finally { done(); }
    })));
  }

  pushDraft(t, session, cx) {
    const text = this.input.value(), images = this.attachments.slice();
    const sig = `${text}\u0000${images.map(a => a.file).join("|")}`;
    if (this.mirror?.session === session && this.mirror.sig === sig) return;
    this.queueMirror(cx, async () => {
      const paths = await this.placeImages(t, images);
      const { pastes, pasted } = draftPastes(t.harness, paths, text);
      const r = await inputBox("set", t, JSON.stringify(pastes));
      if (!r.ok) return;
      const box = r.box ?? "";
      const textBox = textOfBox(t.harness, box);
      this.mirror = { session, sig, images, paths, pasted, textBox, box, foreign: false };
    });
  }

  /** The agent's box back into the chat. */
  pullDraft(t, session, cx) {
    this.queueMirror(cx, async cx => {
      const r = await inputBox("read", t);
      if (!r.ok) return;
      const box = r.box;
      if (box == null || target()?.address !== t.address || shared("herdr-chat.mode") !== "chat") return;
      const m = this.mirror?.session === session ? this.mirror : null;
      if (m && box === m.box) return;
      const { text, kept, foreign } = readBack(t.harness, box, m);
      if (foreign) {
        this.mirror = { ...(m ?? { session, sig: "", images: [], paths: [], pasted: "", textBox: "" }), box, foreign: true };
        this.host.note = `${t.label}'s input box has an image that was pasted into the terminal itself, and ${t.label} keeps that image where the chat can't read it. Send that draft from the Terminal view, or remove the image there.`;
        cx.notify();
        return;
      }
      const dropped = this.attachments.filter(a => m?.images.includes(a) && !kept.includes(a));
      this.forget(dropped.map(a => a.file));
      this.attachments = [...new Set([...kept, ...this.attachments.filter(a => !m?.images.includes(a))])];
      if (text !== this.input.value()) this.setText(text);
      const sig = `${text}\u0000${this.attachments.map(a => a.file).join("|")}`;
      this.mirror = { ...(m ?? { session, images: [], paths: [], pasted: "", textBox: "" }), session, sig, box, foreign: false };
      this.keepDraft(cx);
      cx.notify();
    });
  }

  /** The reply box's draft kept for session `from` (default: the one shown), and `key`'s put in it. */
  swapDraft(key, from = this.host.key) {
    if (from) {
      const text = this.input.value(), attachments = this.attachments;
      if (text || attachments.length) this.drafts.set(from, { text, attachments });
      else this.drafts.delete(from);
    }
    const draft = key ? this.drafts.get(key) ?? savedDraft(key) : null;
    this.setText(draft?.text ?? "");
    this.attachments = draft?.attachments ?? [];
    this.mirror = null;
  }

  /** `hc put` each image beside the agent's terminal (this computer or another) and return where they landed. */
  placeImages(t, attached) {
    return placeAll(attached, sessionOf(t), t.machine, async file => {
      const r = await hc(["put", "--json", t.address, file]);
      let path = null;
      try { path = r.code === 0 ? JSON.parse(r.stdout).path : null; } catch {}
      if (!path) throw new Error((r.stderr || r.stdout || "hc put failed").trim());
      return path;
    });
  }

  /** Sent images keep their previews in sent/, so the message's bubble can show them. */
  keepSent(attached, placed, t, cx) {
    cx.spawn(async cx => { for (const n of await keepSent(attached.map(a => a.file), placed, t.machine)) this.sent.add(n); cx.notify(); });
  }

  /** Fetches, once each, the images in `messages` that have no preview in sent/ yet, from the agent's machine. */
  previewsFor(t, messages, cx) {
    if (!t || !this.sentReady || messages === this.scanned) return;
    this.scanned = messages;
    for (const m of messages) for (const path of m.images ?? []) {
      const name = previewName(path, t.machine);
      if (previewFile(this.sent, path, t.machine) || this.fetching.has(name)) continue;
      this.fetching.add(name);
      cx.spawn(async cx => { const file = await fetchSent(path, t.machine); if (file) { this.sent.add(file); cx.notify(); } });
    }
  }

  /** Drops the previews of terminals that are gone. */
  async pruneSent() {
    const r = await hc(["ls", "--all", "--json"]).catch(() => null);
    let listing = null;
    try { listing = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch {}
    const stale = staleSent([...this.sent], listing);
    await dropSent(stale);
    for (const n of stale) this.sent.delete(n);
  }

  /** Preview copies left by a copy that closed before sending them: anything older than a day. */
  pruneCache() {
    pruneOld(attachDir(), keptImages().map(f => f.split(/[\\/]/).pop()), ["sent"]);
  }

  /** Takes the box's text and images out of it, for sending or queueing: null when it holds nothing. */
  takeBox(cx) {
    const typed = this.input.value().trim(), attached = this.attachments.slice();
    if (!typed && !attached.length) return null;
    this.input.set_value("");
    this.attachments = this.attachments.filter(a => !attached.includes(a));
    this.keepDraft(cx);
    cx.notify();
    return { text: typed, attachments: attached };
  }

  /** Sends what's in the box to the shown agent. */
  send(cx) {
    const t = target();
    if (!t || this.blank() || this.host.sending) return;
    noteUsedAgent(t);
    const { text, attachments } = this.takeBox(cx);
    this.deliver(t, this.host.key, text, attachments, cx);
  }

  /**
   * Alt+Enter: while the agent works, the box's message waits under it (queued) until the turn ends, rather than
   * reaching the agent mid-turn; otherwise it's sent at once.
   */
  queue(cx) {
    this.enterAt = this.queuedAt = Date.now();
    const t = target();
    if (!t || this.blank()) return;
    if (t.status !== "working") { this.send(cx); return; }
    noteUsedAgent(t);
    const { text, attachments } = this.takeBox(cx);
    this.queued.add(this.host.key, { text, attachments: attachments.map(keptImage) });
    cx.notify();
  }

  /** Sends the queued message at `index` right away, without waiting for the agent's turn to end. */
  sendQueued(owner, index, cx) {
    const t = target();
    if (!t || chatKey(t) !== owner || this.host.sending) return;
    const next = this.queued.takeAt(owner, index, Date.now());
    if (!next) return;
    noteUsedAgent(t);
    this.deliver(t, owner, next.text, next.attachments, cx);
    cx.notify();
  }

  /**
   * Sends the next queued message of each session whose agent finished its turn (MessageQueue.take), shown or not; a
   * message that fails goes back to its session's draft with a note.
   */
  drainQueue(cx) {
    if (this.host.sending) return;
    const targets = [...agentTargets(), ...subAgentTargets()];
    for (const owner of this.queued.owners()) {
      const t = targets.find(a => chatKey(a) === owner);
      if (!t) continue;
      const next = this.queued.take(owner, t.status, Date.now());
      if (!next) continue;
      this.deliver(t, owner, next.text, next.attachments, cx);
      cx.notify();
      return;
    }
  }

  /**
   * Sends `typed` and `attached` to the agent `t` for the session `owner`; on failure they go back to that session's
   * draft (the box, when it's shown) and the note says why.
   */
  deliver(t, owner, typed, attached, cx) {
    this.host.sending = true;
    const compact = Boolean(typed && !attached.length && t.status !== "blocked" && isCompactCommand(typed, t.harness));
    if (compact && owner === this.host.key) {
      this.host.startCompacting(owner);
      cx.timer.after(1500, cx => this.host.checkScreenCompact(cx, t));
    }
    else if (typed && t.status !== "blocked" && !typed.startsWith("/") && owner === this.host.key) {
      this.host.dropCompacting(owner);
      this.host.showPending(owner, typed);
    }
    const restore = () => {
      this.host.dropPending(owner, typed);
      if (compact) this.host.dropCompacting(owner);
      if (this.host.key !== owner) {
        const d = this.drafts.get(owner) ?? { text: "", attachments: [] };
        this.drafts.set(owner, { text: d.text.trim() ? d.text : typed, attachments: [...attached, ...d.attachments] });
        storeDraft(owner, this.drafts.get(owner));
        return;
      }
      if (!this.input.value().trim()) this.setText(typed);
      this.attachments = [...attached.filter(a => !this.attachments.includes(a)), ...this.attachments];
      storeDraft(owner, { text: this.input.value(), attachments: this.attachments });
    };
    cx.spawn(async cx => {
      try {
        if (t.status === "blocked" && !(await this.host.card.stillCurrent(t))) throw new Error("The prompt changed. Review it again before answering.");
        if (canMirror(t.harness) && t.status !== "blocked") {
          await this.mirrorChain;
          if (this.mirror?.session === sessionOf(t) && this.mirror.foreign)
            throw new Error(`${t.label}'s input box has an image pasted in the terminal. Send that draft from the terminal, or clear it there, first.`);
          if ((await inputBox("set", t, "[]")).ok && this.shown(t)) this.mirror = null;
        }
        const placed = await this.placeImages(t, attached);
        const thread = this.daemonThread(t, typed);
        if (thread) {
          const d = await askDaemon(t, { op: "send", thread, text: typed, images: placed });
          if (d.sent) { this.delivered(t, attached, placed, cx); return; }
          if (d.sent !== false) throw new Error(`Check whether ${t.label} got the message before sending it again (${d.error || "no answer"}).`);
        }
        if (imageStyle(t.harness) === "paste") {
          for (const path of placed) {
            const p = await inputBox("paste", t, path);
            if (!p.ok) throw new Error(`Couldn't paste the image into ${t.label}: ${p.error}`);
          }
          if (!typed) {
            const k = await pressKeys(t, ["enter"]);
            if (k.code !== 0) throw new Error(k.stderr || "Send failed");
            this.keepSent(attached, placed, t, cx);
            if (this.shown(t)) this.host.list.follow();
            return;
          }
        }
        const sent = sendMessage(t, withImages(t.harness, placed, typed), t.status === "blocked");
        const r = await (typed.startsWith("/") && !compact && !attached.length ? Promise.race([sent, this.followCommand(t, typed, cx)]) : sent);
        if (r.code !== 0) throw new Error(r.stderr || "Send failed");
        if (t.harness.skills?.enterTwice && skillToken(typed, [t.harness.skills.invoke[0]])) { await cx.sleep(400); await pressKeys(t, ["enter"]); }
        this.delivered(t, attached, placed, cx);
      } catch (e) { this.host.note = String(e); restore(); }
      finally { this.host.sending = false; cx.notify(); }
    });
  }

  /**
   * After a message reaches the agent: its images are kept for the conversation and, when its chat is the one shown,
   * its box starts empty and the list follows it.
   */
  delivered(t, attached, placed, cx) {
    this.keepSent(attached, placed, t, cx);
    if (!this.shown(t)) return;
    this.mirror = { session: sessionOf(t), sig: "\u0000", images: [], paths: [], pasted: "", textBox: "", box: "", foreign: false };
    this.host.list.follow();
  }

  /**
   * A command that opens something in the agent's terminal (a list of sessions, settings) takes its input box away: the
   * Terminal view is shown for it, with the keyboard, and Chat again once the box is back and the conversation read,
   * unless the person went elsewhere meanwhile. A harness whose box can't be read gets this for picking a session only,
   * and no way back. Resolves as a send that worked once it opened something: hc's own waits seconds for a turn it never
   * starts.
   */
  followCommand(t, typed, cx) {
    const here = mode => this.shown(target()) && this.shown(t) && shared("herdr-chat.mode") === mode;
    if (!canMirror(t.harness)) { if (picksSession(typed) && here("chat")) showView("terminal"); return new Promise(() => {}); }
    const boxGone = async () => { const r = await inputBox("read", t); return r.ok ? r.box == null : null; };
    return new Promise(done => cx.spawn(async cx => {
      let opened = false;
      for (const wait of LOOKS) {
        await cx.sleep(wait);
        if (!here("chat") || target().status === "blocked") return;
        if ((opened = await boxGone())) break;
      }
      if (!opened || !here("chat") || target().status === "blocked") return;
      showView("terminal");
      done({ code: 0 });
      do {
        await cx.sleep(LOOK_AGAIN);
        if (!here("terminal")) return;
      } while (await boxGone() !== false);
      await this.host.reread(cx, READ_WAIT);
      if (here("terminal")) showView("chat");
    }));
  }

  /** Whether the agent `t` is the one whose chat is shown. */
  shown(t) {
    return chatKey(t) === this.host.key;
  }

  /** The conversation to send `typed` to through the agent's daemon, or "" to type it into the terminal. */
  daemonThread(t, typed) {
    return viaDaemon(t.harness, t.status, typed) && chatKey(t) === this.host.key ? t.harness.daemon.thread(this.host.sessionPath) : "";
  }

  /**
   * The shown session's queued messages (Alt+Enter), above the reply box: each a line with its text, sent when the
   * agent's turn ends, with buttons to send it right away or drop it.
   */
  queuedStrip(t, active) {
    const owner = this.host.key, items = this.queued.list(owner);
    if (!items.length) return null;
    const canSend = Boolean(active) && !this.host.sending;
    return v_flex().w_full().gap(4).children(items.map((m, i) => {
      const images = m.attachments.length ? `${m.attachments.length} image${m.attachments.length > 1 ? "s" : ""}` : "";
      return h_flex().id(`queued-${i}`).w_full().h(30).pl(14).pr(6).gap(8).items_center().rounded(12).border_1().border_color(t.border)
        .bg(this.host.backdropShown ? `${t.surface.slice(0, 7)}a6` : t.surface).tooltip("Sends when the agent's turn ends")
        .child(icon("clock", 13, t.dim))
        .child(div().flex_none().text_size(12).text_color(t.dim).child("Queued"))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(m.text.replace(/\s+/g, " ") || images))
        .when(Boolean(m.text && images), el => el.child(div().flex_none().text_size(12).text_color(t.dim).child(images)))
        .child(h_flex().flex_none().gap(2).items_center()
          .child(div().id(`queued-send-${i}`).size(20).flex_none().flex().items_center().justify_center().rounded(5)
            .when(canSend, el => el.cursor_pointer().hover(s => s.bg(t.raised))
              .on_click((_e, cx) => this.sendQueued(owner, i, cx)))
            .tooltip("Send now")
            .child(icon("arrow-up", 12, canSend ? t.muted : t.dim)))
          .child(div().id(`queued-drop-${i}`).size(20).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
            .hover(s => s.bg(t.raised)).tooltip("Don't send it")
            .on_click((_e, cx) => { this.queued.remove(owner, i); cx.notify(); })
            .child(icon("x", 12, t.muted))));
    }));
  }

  /**
   * The reply box (attachments and the text, nothing to press inside it) and the row under it: `footer` (the model,
   * effort, mode and context) with the send or stop button at its end, so the box grows only with what's typed.
   */
  render(t, active, footer = null) {
    const ready = (Boolean(this.input.value().trim()) || this.attachments.length > 0) && !this.host.sending && Boolean(active);
    const stopping = active?.status === "working" && !this.input.value().trim() && !this.attachments.length;
    const button = stopping
      ? div().id("stop").size(32).flex_none().flex().items_center().justify_center().rounded(16)
        .bg(t.foreground).text_color(t.background).tooltip("Stop (Esc)")
        .when(!this.host.stopping, el => el.cursor_pointer().hover(s => s.opacity(0.85)).on_click((_e, cx) => this.host.stop(cx)))
        .child(svg(`${ICONS}/stop-filled.svg`).size(14))
      : div().id("send").size(32).flex_none().flex().items_center().justify_center().rounded(16)
        .bg(ready ? t.accent : t.raised).text_color(ready ? t.accent_foreground : t.dim)
        .when(ready, el => el.cursor_pointer().hover(s => s.opacity(0.88)).on_click((_e, cx) => this.send(cx)))
        .when(ready && active?.status === "working", el => el.tooltip("Send now (Enter) · after this turn (Alt+Enter)"))
        .child(svg(`${ICONS}/arrow-up.svg`).size(16));
    const menu = this.menu.render(t, active), queued = this.queuedStrip(t, active);
    return v_flex().w_full().max_w(COLUMN).gap(6).relative()
      .when(Boolean(menu), el => el.child(menu))
      .when(Boolean(queued), el => el.child(queued))
      .child(h_flex().id("composer-box").w_full().px(16).py(8).items_end().rounded(18).border_1().border_color(t.input)
        .bg(this.host.backdropShown ? `${t.surface.slice(0, 7)}a6` : t.surface)
        .child(v_flex().flex_1().min_w(0)
          .when(this.attachments.length > 0, el => el.child(this.attachmentStrip(t)))
          .child(this.field(t, 15))))
      .child(h_flex().w_full().gap(8).items_end()
        .child(div().flex_1().min_w(0).child(footer ?? h_flex().w_full().min_h(24).px(4).items_center().justify_center().text_size(11.5).text_color(t.dim)
          .child(active ? `Sends to the live ${active.label} terminal · drop or paste an image to attach it` : "")))
        .child(button));
  }
}
