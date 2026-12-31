import { div, image } from "gpui-kit";
import { shared } from "herdr";
import { v_flex, h_flex, TextView } from "gpui-base";
import { COLUMN, icon, mono, disclosure, bubble } from "./primitives.js";
import { SENT_DIR, previewFile } from "../images.js";
import { KINDS, summary, stepLabel, stepText } from "../model/transcript.js";
import { peekDiagram } from "../diagrams.js";
import { fileLink } from "../model/links.js";
import { turnDuration } from "../time.js";
import { senderName } from "../model/hc-notes.js";
import { COPY_BUTTON, COPY_ROW_H, COPY_LINE_GAP, chipWidth, packCopyRow } from "../copy-row.js";

/**
 * A code block in a box titled with its language; with `copied` set (true once copied), a copy icon sits at the top
 * right.
 */
function codeBox(id, lang, source, t, copied) {
  const body = source.replace(/\n$/, "").split("\n").map(l => l.replace(/\t/g, "    ") || " ").join("\n");
  return v_flex().id(id).w_full().rounded(10).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
    .child(h_flex().h(30).px(12).gap(6).items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().text_size(11.5).text_color(t.muted).child(lang || "text"))
      .when(copied === true, el => el.child(div().text_size(11.5).text_color(t.muted).child("Copied")))
      .when(copied !== undefined, el => el.child(icon(copied ? "check" : "copy", 14, t.muted))))
    .child(div().px(12).py(8).w_full().font_family(mono()).text_size(12.5).text_color(t.foreground).child(body));
}

/** Namespaces row element IDs when drawn inside the off-screen measurer so they never collide with visible rows. */
const rowId = (ctx, name) => ctx.measuring ? `m-${name}` : name;

/** A fenced code block of a reply as a row of its own: clicking it copies the code (see onItemClick in main.js). */
function codeRow(m, ctx) {
  return codeBox(rowId(ctx, `code-${m.key}`), m.lang, m.text, ctx.t, ctx.copied === m.key);
}

/**
 * A small icon button under the conversation (a diagram's, bordered; a message's copy, bare and smaller): the icon a
 * check once it's done.
 */
function toolButton(t, id, glyph, done, busy, tip, bordered = true, size = 28) {
  return div().id(id).w(size === 28 ? TOOL_BUTTON : size).h(size).flex_none().flex().items_center().justify_center().rounded(size === 28 ? 8 : 6)
    .when(bordered, el => el.border_1().border_color(t.border)).hover(s => s.bg(t.raised)).tooltip(busy ? "Copying…" : done ? "Copied" : tip)
    .child(icon(done ? "check" : glyph, size === 28 ? 14 : 13, done || busy ? t.foreground : t.muted));
}

/**
 * The copy button under an agent's response, at the left, or under one of the person's messages, at the right
 * (`prompt`): clicking the row copies it (see onItemClick in main.js). Always shown: a list row can't react to hovering
 * the message above it (no per-row hover in the list yet), so a hover-only bar would only show over its own strip. A
 * response's files (m.files, the ones it links to) follow its button as chips, then its turn numbers (m.stats), each
 * with its icon: time, output tokens, tokens per second; items that exceed the column width spill onto the next line.
 */
function copyRow(m, ctx) {
  const { t, copied, inner } = ctx;
  const done = copied === m.key;
  const copyBtn = toolButton(t, rowId(ctx, `copy-${m.key}`), "copy", done, false, m.prompt ? "Copy your message" : "Copy the response", false, COPY_BUTTON);
  if (m.prompt) {
    return h_flex().id(rowId(ctx, `copy-row-${m.key}`)).w_full().h(COPY_ROW_H).items_center().justify_end().child(copyBtn);
  }
  const lines = packCopyRow(m, inner);
  const renderItem = item => {
    const el = item.kind === "copy" ? copyBtn
      : item.kind === "file" ? fileChip(t, rowId(ctx, `fc-${m.key}-${item.index}`), item.file)
      : h_flex().id(rowId(ctx, `st-${item.glyph}-${m.key}`)).flex_none().gap(5).items_center().tooltip(item.tip)
        .child(icon(item.glyph, 12, t.dim)).child(div().text_size(11.5).text_color(t.dim).child(item.text));
    return item.gap ? el.ml(item.gap) : el;
  };
  return v_flex().id(rowId(ctx, `copy-row-${m.key}`)).w_full().gap(COPY_LINE_GAP)
    .children(lines.map((line, li) => h_flex().id(rowId(ctx, `copy-line-${m.key}-${li}`)).w_full().h(COPY_ROW_H).items_center().children(line.map(renderItem))));
}

/** A file or image a response links to, in its copy row: icon and name, the path in its tooltip; a click opens it. */
function fileChip(t, id, f) {
  return h_flex().id(id).w(chipWidth(f.name)).h(24).flex_none().px(8).gap(6).items_center().rounded(6).hover(s => s.bg(t.raised))
    .tooltip(`Open ${fileLink(f.url, ".") ?? f.name}`)
    .child(icon(f.image ? "image" : "file-text", 13, t.muted))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(f.name));
}

/** "8s", "42s", "3m 05s", "1h 02m" (core's turnDuration). */
export const duration = turnDuration;

/** Markdown with each fenced code block in a titled box of its own. */
function markdown(id, source, t) {
  if (!source.includes("```")) return TextView.markdown(id, source).selectable(true).text_color(t.foreground);
  const parts = source.split(/```([^\n`]*)\n([\s\S]*?)```/g);
  if (parts.length === 1) return TextView.markdown(id, source).selectable(true).text_color(t.foreground);
  const blocks = [];
  for (let i = 0; i < parts.length; i += 3) {
    if (parts[i]?.trim()) blocks.push(TextView.markdown(`${id}-t${i}`, parts[i].trim()).selectable(true).text_color(t.foreground));
    if (i + 2 < parts.length) {
      blocks.push(codeBox(`${id}-c${i}`, parts[i + 1]?.trim(), parts[i + 2], t));
    }
  }
  return v_flex().w_full().gap(12).children(blocks);
}

/** A group's title line; opened, its steps follow as rows of their own (stepRows). */
function toolsRow(m, { t, open, thoughtSummary }) {
  const kinds = [...new Set(m.calls.map(c => c.k).filter(k => k !== "think"))];
  const glyph = !kinds.length ? "brain" : kinds.length === 1 ? (KINDS[kinds[0]] ?? KINDS.other).icon : "layers";
  const title = summary(m.calls);
  return v_flex().w_full().child(disclosure(t, glyph, thoughtSummary && title === "Thought process" ? "Thought summaries" : title, Boolean(open[m.key])));
}

/** One step of an opened group: a thought in full markdown, or a call with its output in a box. */
function stepRow(m, ctx) {
  const { t, open: opened, thoughtSummary } = ctx;
  const i = m.key, c = m.call, open = Boolean(opened[i]), shown = stepText(c, open);
  const toggle = shown.more || open && stepText(c, false).more;
  const body = !shown.text ? null
    : c.k === "think" ? div().w_full().pb(4).child(TextView.markdown(rowId(ctx, `think-${i}`), shown.text).selectable(true).text_size(13).text_color(t.muted))
    : div().w_full().px(10).py(7).rounded(8).border_1().border_color(t.border).bg(t.raised).font_family(mono()).text_size(12).text_color(t.muted)
      .child(shown.text.split("\n").map(l => l || " ").join("\n"));
  return v_flex().w_full().ml(6).pl(16).border_l(1).border_color(t.border).pb(m.last ? 6 : 2)
    .child(h_flex().h(28).gap(10).items_center().min_w(0)
      .child(div().flex_none().text_size(12.5).font_semibold().text_color(t.foreground).child(stepLabel(c, thoughtSummary)))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_family(mono()).text_color(t.muted).child(c.d || ""))
      .when(toggle, el => el.child(h_flex().flex_none().gap(4).items_center().text_size(12).text_color(t.dim)
        .child(open ? "Show less" : shown.hidden ? `${shown.hidden} more lines` : "Show all")
        .child(icon(open ? "chevron-down" : "chevron-right", 12, t.dim)))))
    .when(body, el => el.child(body));
}

/** An image in the person's message: its preview in sent/, else a chip with its name. */
function sentImage(t, id, path, sent, machine) {
  const name = path.split(/[\\/]/).pop(), preview = previewFile(sent, path, machine);
  if (preview) return div().id(id).size(120).flex_none().rounded(12).overflow_hidden().border_1().border_color(t.border).bg(t.raised)
    .tooltip(name).child(image(`${SENT_DIR}/${preview}`).size_full());
  return h_flex().id(id).h(32).px(10).gap(6).flex_none().items_center().rounded(8).bg(t.raised).text_size(12.5).text_color(t.muted)
    .child(icon("image", 14, t.muted)).child(name || "Pasted image");
}

/** A message: the person's in a bubble (its images above it), the agent's as plain markdown across the column. */
function messageRow(m, ctx) {
  const { t, width, inner, sent, machine } = ctx;
  if (m.role === "user") {
    const col = inner ?? Math.min(COLUMN, Math.max(80, width - 48));
    const room = Math.max(80, Math.min(620, Math.round(col * 0.85)));
    if (m.from) return fromRow(m, ctx, room);
    const text = m.text ? bubble(t, room, markdown(rowId(ctx, `body-${m.key}`), m.text, t)) : null;
    if (!m.images?.length) return text;
    return v_flex().w_full().gap(8)
      .child(h_flex().w_full().justify_end().flex_wrap().gap(8).children(m.images.map((p, i) => sentImage(t, rowId(ctx, `img-${m.key}-${i}`), p, sent, machine))))
      .when(Boolean(text), el => el.child(text));
  }
  return div().w_full().text_size(15).text_color(t.foreground).child(markdown(rowId(ctx, `body-${m.key}`), m.text, t));
}

/**
 * A message another agent sent with `hc send` (core's hc-notes.js): on the left, as it isn't the person's, outlined and
 * named for its sender, apart from this agent's own replies (plain text, no bubble).
 */
function fromRow(m, ctx, room) {
  const { t, machine } = ctx;
  return v_flex().w_full().gap(4).items_start()
    .child(h_flex().gap(5).items_center().text_size(11.5).text_color(t.dim)
      .child(icon("bot-small", 12, t.dim)).child(`From ${senderName(m.from, a => (shared("agents.titles") ?? {})[a] ?? null, machine ?? null)}`))
    .child(div().max_w(room).px(16).py(11).rounded(18).border_1().border_color(t.border).bg(t.background).text_size(15)
      .text_color(t.foreground).child(markdown(rowId(ctx, `body-${m.key}`), m.text, t)));
}

/**
 * hc's notice about a terminal the agent started (it exited, it's blocked): centred, small, outlined as another
 * agent's message is (it isn't the person's either).
 */
function noticeRow(m, { t }) {
  return h_flex().w_full().justify_center()
    .child(h_flex().gap(6).items_center().px(12).py(6).rounded(14).border_1().border_color(t.border).text_size(12).text_color(t.dim)
      .child(icon("terminal", 12, t.dim)).child(m.text));
}

/** A context compaction boundary: flanking rules around the label and token count, centred across the column. */
function compactRow(m, { t }) {
  return h_flex().w_full().py(4).gap(12).items_center()
    .child(div().flex_1().h(1).bg(t.border))
    .child(h_flex().flex_none().gap(6).items_center().px(10).py(4).rounded(12).border_1().border_color(t.border).text_size(12).text_color(t.dim)
      .child(icon("layers", 12, t.dim)).child(m.text))
    .child(div().flex_1().h(1).bg(t.border));
}

/**
 * A ```mermaid block from a reply, as its own row: the picture alone, in the reply's column; a click opens it larger
 * (openDiagram).
 */
function diagramRow(m, ctx) {
  const { t, width } = ctx;
  const d = peekDiagram(m.text, t);
  if (d.state === "unseen" || d.state === "queued") return div().w_full().h(24).flex().items_center().text_size(12.5).text_color(t.dim).child("Drawing diagram…");
  if (d.state === "failed") return v_flex().w_full().gap(6)
    .child(markdown(rowId(ctx, `diagram-src-${m.key}`), "```mermaid\n" + m.text + "\n```", t))
    .child(div().text_size(12).text_color(t.dim).child(`Couldn't draw this diagram: ${d.error}`));
  const room = Math.min(COLUMN, Math.max(280, Math.floor(width) - 50));
  const w = Math.min(d.width, room), h = Math.round(d.height * w / d.width);
  return div().id(rowId(ctx, `diagram-${m.key}`)).w_full().cursor_pointer().tooltip("Click to open it larger").child(image(d.rel).w(w).h(h));
}

export const TOOL_BUTTON = 30, TOOL_GAP = 6;

function diagramToolsRow(m, ctx) {
  const { t, copied } = ctx;
  const button = (which, glyph, tip) => toolButton(t, rowId(ctx, `dt-${which}-${m.key}`), glyph, copied === `${m.key}:${which}`, copied === `${m.key}:${which}:busy`, tip);
  return h_flex().w_full().h(32).gap(TOOL_GAP).items_center().justify_start()
    .child(button("image", "image", "Copy the diagram as a picture"))
    .child(button("code", "copy", "Copy the diagram's mermaid code"));
}

/**
 * One conversation row, drawn from the row alone and `ctx` ({ t, open, width, sent, machine }), with the gap that
 * starts a turn.
 */
export function row(m, ctx) {
  const body = m.kind === "tools" ? toolsRow(m, ctx)
    : m.kind === "step" ? stepRow(m, ctx)
    : m.kind === "note" ? div().w_full().text_size(12.5).text_color(ctx.t.dim).child(m.text)
    : m.kind === "notice" ? noticeRow(m, ctx)
    : m.kind === "compact" ? compactRow(m, ctx)
    : m.kind === "diagram" ? diagramRow(m, ctx)
    : m.kind === "diagram-tools" ? diagramToolsRow(m, ctx)
    : m.kind === "code" ? codeRow(m, ctx)
    : m.kind === "copy" ? copyRow(m, ctx)
    : messageRow(m, ctx);
  return body;
}
