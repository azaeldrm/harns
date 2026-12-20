import { div, image } from "gpui-kit";
import { h_flex, Textarea, TextareaState } from "gpui-base";
import { exec } from "herdr";
import { onWindows, modFile, removeFiles } from "../platform.js";
import { savedDraft, storeDraft } from "../draft.js";
import { IMAGE_FILE, attachDir, attachName, ATTACH_DIR } from "../images.js";
import { caretOf, lineMove } from "../model/caret.js";
import { icon } from "../ui/primitives.js";
import { SkillMenu } from "./skill-menu.js";
import { LAYOUT_KEYS, passKey, bindComposerKeys } from "../keys.js";

const DRAFT_PAUSE = 400;

/**
 * A box a message to an agent is written in: its text and images (pasted, dropped, shown, removed), the skill menu, the
 * keys and the draft kept across reloads. The reply box (Composer) and the new session's box (Home) are both one, and
 * say what differs: `key` (whose draft it is), `note` (where a problem is told), `menuAgent()` (the agent whose skills
 * are offered), `send(cx)`, `queue(cx)` (Alt+Enter) and `escape(cx)` (Esc with the menu closed).
 */
export class MessageBox {
  constructor(cx, { placeholder, rows, most }) {
    this.input = TextareaState.new({ placeholder, rows });
    this.input.set_soft_wrap(true);
    this.input.set_auto_grow(rows, most);
    this.input.on("submit", (e, cx) => { if (!e?.shift && Date.now() - (this.queuedAt ?? 0) > 400) this.enter(cx); });
    this.input.on("change", (_e, cx) => {
      if (Date.now() - (this.enterAt ?? 0) < 400) {
        const v = this.input.value(), s = v.replace(/\r?\n$/, "");
        if (s !== v) this.input.set_value(s);
      }
      this.keepDraft(cx);
      this.typed(cx);
      const sig = this.uiSignature();
      if (sig !== this.lastUiSig) { this.lastUiSig = sig; cx.notify(); }
    });
    this.input.on("paste_other", (_e, cx) => { if (Date.now() - (this.imagePasteAt ?? 0) > 800) this.pasteImage(cx); });
    bindComposerKeys(cx);
    this.menu = new SkillMenu(this);
    this.attachments = []; this.drafts = new Map(); this.lastUiSig = "";
  }

  /**
   * What the JS view outside the native Textarea depends on: whether anything is typed (send/stop toggle) and what the
   * skill menu shows. Ordinary keystrokes leave this unchanged so the chat list never re-renders while typing.
   */
  uiSignature() {
    const hasText = Boolean(this.input.value().trim());
    const v = this.menu.view(this.menuAgent());
    return `${hasText ? 1 : 0}|${v ? `${this.menu.index}:${v.items.map(s => s.text).join("\0")}` : ""}`;
  }

  /** Runs after each change to the text. */
  typed(_cx) {}

  /** Puts `text` in the box with the cursor after it, ready to go on typing. */
  setText(text) {
    this.input.set_value(text);
    this.input.set_selected_range({ start: text.length, end: text.length });
    this.lastUiSig = this.uiSignature();
  }

  /** Whether the box holds nothing to send. */
  blank() {
    return !this.input.value().trim() && !this.attachments.length;
  }

  /** Saves the box's draft (text and images) once typing pauses, so a reload of the chat keeps it. */
  keepDraft(cx) {
    const key = this.key, token = this.draftToken = (this.draftToken ?? 0) + 1;
    if (!key) return;
    this.unsaved = true;
    cx.spawn(async cx => {
      await cx.sleep(DRAFT_PAUSE);
      if (token === this.draftToken && key === this.key) this.saveDraft();
    });
  }

  /** Saves the shown draft now: when typing pauses, and when the box closes. */
  saveDraft() {
    this.unsaved = false;
    if (this.key) storeDraft(this.key, { text: this.input.value(), attachments: this.attachments });
  }

  /** Runs a prepare script; resolves with the preview copy's path, or null with the reason in the note. */
  async prepare(args, label) {
    const r = onWindows()
      ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", modFile("prepare-image.ps1"), ...args.windows]).catch(e => ({ code: 1, stderr: String(e) }))
      : await exec("sh", args.unix).catch(e => ({ code: 1, stderr: String(e) }));
    const file = (r.stdout ?? "").trim().split(/\r?\n/).pop();
    if ((r.code === 0 || r.code === 5) && file) {
      if (r.code === 5) this.note = `${label} is over 250 KB and nothing here can shrink it (install ImageMagick), so the agent may not attach it.`;
      return file;
    }
    if (r.code === 3) return null;
    this.note = r.code === 4
      ? "Pasting images needs wl-paste (Wayland), xclip (X11) or pngpaste (macOS). Drop the file instead."
      : `Couldn't attach ${label}: ${(r.stderr || "it couldn't be read").trim()}`;
    return null;
  }

  /** Adds an image to the draft of `owner`, the session it was added in, even if another one shows now. */
  attach(file, name, cx, owner = this.key) {
    const a = { name, file, rel: `${ATTACH_DIR}/${file.split(/[\\/]/).pop()}` };
    if (owner === this.key) { this.attachments.push(a); this.keepDraft(cx); }
    else {
      const d = this.drafts.get(owner) ?? savedDraft(owner) ?? { text: "", attachments: [] };
      const next = { ...d, attachments: [...d.attachments, a] };
      this.drafts.set(owner, next);
      storeDraft(owner, next);
    }
    cx.notify();
  }

  /** Deletes preview copies: after a send, or when one is removed from the box. */
  forget(files) {
    removeFiles(files);
  }

  /** Dropped files: images get a preview copy (shrunk when big) and are attached; anything else is ignored. */
  dropFiles(paths, cx) {
    const images = paths.filter(p => IMAGE_FILE.test(p));
    if (!images.length) { this.note = "Only images can be attached (png, jpg, gif, webp)."; cx.notify(); return; }
    const owner = this.key;
    cx.spawn(async cx => {
      for (const source of images) {
        const label = source.split(/[\\/]/).pop(), name = attachName(source);
        const file = await this.prepare({
          unix: [modFile("prepare-image.sh"), source, attachDir(), name],
          windows: ["-Source", source, "-Folder", attachDir(), "-Name", name],
        }, label);
        if (file) this.attach(file, label, cx, owner);
        else cx.notify();
      }
    });
  }

  /** Ctrl+V with an image (and no text) on the clipboard: attached like a dropped file. */
  pasteImage(cx) {
    const owner = this.key;
    cx.spawn(async cx => {
      const name = attachName("pasted");
      const file = await this.prepare({
        unix: [modFile("prepare-image.sh"), "--clipboard", attachDir(), name],
        windows: ["-Clipboard", "-Folder", attachDir(), "-Name", name],
      }, "the pasted image");
      if (file) this.attach(file, "Pasted image", cx, owner);
      else cx.notify();
    });
  }

  attachmentStrip(t) {
    return h_flex().w_full().flex_wrap().gap(8).pt(2).pb(4)
      .children(this.attachments.map((a, i) => div().id(`attachment-${i}`).relative().size(64).flex_none().rounded(10).overflow_hidden()
        .border_1().border_color(t.border).bg(t.raised)
        .tooltip(a.name)
        .child(image(a.rel).size_full())
        .child(div().id(`attachment-remove-${i}`).absolute().top(3).right(3).size(18).flex().items_center().justify_center()
          .rounded(9).bg(t.background).border_1().border_color(t.border).text_color(t.muted).cursor_pointer()
          .hover(s => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.forget(this.attachments.splice(i, 1).map(x => x.file)); this.keepDraft(cx); cx.notify(); })
          .child(icon("close", 10, t.muted)))));
  }

  /** ↑ (dir -1) or ↓ (+1) in the box: the skill menu's selection while it's open. */
  lineKey(dir, cx) {
    if (this.menu.move(this.menuAgent(), dir, cx)) return;
    const { start, end } = caretOf(this.input);
    const from = dir < 0 ? start : end;
    const goal = this.lineGoal && this.lineGoal.at === from ? this.lineGoal.column : null;
    const { at, column } = lineMove(this.input.value(), from, dir, goal);
    this.input.set_selected_range({ start: at, end: at });
    this.lineGoal = { at, column };
  }

  /** Enter (without Shift): sends, and never leaves a new line in the box. */
  enter(cx) {
    this.enterAt = Date.now();
    const v = this.input.value(), s = v.replace(/\r?\n$/, "");
    if (s !== v) this.input.set_value(s);
    if (this.menu.enter(this.menuAgent(), cx)) return;
    this.send(cx);
  }

  /** The box's text area with its keys, in text of `size`; what surrounds it is its owner's. */
  field(t, size) {
    const passing = Object.entries(LAYOUT_KEYS).reduce((el, [keystroke, action]) => el.on_action(action, () => passKey(keystroke)),
      div().id("composer-input").w_full().min_w(0).py(4).key_context("HerdrChatReply"));
    return passing
      .on_action("herdr_chat::LineUp", (_e, cx) => this.lineKey(-1, cx))
      .on_action("herdr_chat::LineDown", (_e, cx) => this.lineKey(1, cx))
      .on_action("herdr_chat::Queue", (_e, cx) => { cx.stop_propagation(); this.queue(cx); })
      .on_action("herdr_chat::Stop", (_e, cx) => { if (!this.menu.dismiss(this.menuAgent(), cx)) this.escape(cx); })
      .on_key_down((e, cx) => {
        const paste = e.key === "v" && (e.modifiers.control || e.modifiers.platform) && !e.modifiers.alt;
        if (paste && cx.read_from_clipboard() === undefined) { cx.stop_propagation(); this.imagePasteAt = Date.now(); this.pasteImage(cx); return; }
        if (e.key === "tab" && !e.modifiers.shift && this.menu.accept(this.menuAgent(), cx)) { cx.stop_propagation(); return; }
        if (e.key !== "enter" || e.modifiers.shift || e.modifiers.alt) return;
        cx.stop_propagation();
        this.enter(cx);
      })
      .child(Textarea.new(this.input).w_full().text_size(size).text_color(t.foreground));
  }
}
