const FOOTER = /enter to (select|confirm|submit)|↑\/↓|↑↓|to navigate|esc to cancel|esc (back|dismiss)/i;
const REVIEW = /ready to submit your answers\?/i;
const CHECKBOX = /^\[([ xX✓✔])\]\s*(.*)$/;
const NEXT_ROW = /^\s*(?:[❯›>▸➤]\s+)?Next$/;
const TEXT_ROW = /^(type something\.?|type your own answer|none of the above)$/i;
const CHAT_ROW = /^chat about this$/i;
const STEP_ROW = /\bsubmit\s*→?\s*$/i;
const CUT_STEP_ROW = /^\s*←\s.*[□☐■☑☒]/;
const REVIEW_TITLE = /^\s*review your answers\s*$/i;

/** The screen's lines without hc's notes, trailing space or the frame some harnesses draw around a prompt. */
function screenLines(screen) {
  return screen.replace(/\u00a0/g, " ").split("\n").filter(l => !l.startsWith("[hc]")).map(l => l.replace(/^\s*[┃│] ?/, "").replace(/\s*[┃│]?\s*$/, ""));
}

/**
 * Takes a question's preview box off the lines it shares with the options: the screen without it, and what it showed
 * (its text, how many lines it cut).
 */
function pullPreview(screen) {
  const lines = screen.split("\n");
  let top = -1, bottom = -1;
  for (let y = lines.length - 1; y >= 0 && top < 0; y--) {
    if (bottom < 0 && /[└]─+[┘]\s*$/.test(lines[y])) bottom = y;
    else if (bottom >= 0 && /[┌]─+[┐]\s*$/.test(lines[y])) top = y;
  }
  if (top < 0) return { screen, preview: null };
  const text = [];
  let hidden = 0;
  for (let y = top; y <= bottom; y++) {
    const at = lines[y].search(/[┌│├└]/);
    if (at < 0) continue;
    const cell = lines[y].slice(at).trim();
    const cut = /(\d+) lines? hidden/.exec(cell);
    if (cut) hidden = Number(cut[1]);
    else if (cell[0] === "│") text.push(cell.slice(1).replace(/\s*│$/, "").replace(/^ /, ""));
    lines[y] = lines[y].slice(0, at).trimEnd();
  }
  for (let y = bottom + 1; y <= bottom + 3 && y < lines.length; y++) if (/^\s*Notes:/.test(lines[y])) lines[y] = "";
  return { screen: lines.join("\n"), preview: { text, hidden } };
}

/**
 * The line that closes a prompt, or -1. The review step has no footer, so its question closes it, or, where Claude
 * Code leaves that out too, its title with the cursor on an option below it. A harness's `working` pattern is the line it
 * shows under its box while it works, which says how to stop it in a prompt's words (agy's "esc to cancel").
 */
function findFooter(lines, end, working) {
  const busy = working ? new RegExp(working, "i") : null;
  for (let y = end; y >= Math.max(0, end - 6); y--) if (FOOTER.test(lines[y]) && !busy?.test(lines[y])) return y;
  for (let y = end; y >= Math.max(0, end - 6); y--) if (REVIEW.test(lines[y])) return lines.length;
  let title = end;
  while (title >= 0 && !REVIEW_TITLE.test(lines[title])) title--;
  if (title >= 0 && end - title < 40 && lines.slice(title, end + 1).some(l => /^\s*[❯›>▸➤]\s+\d+[.)]\s/.test(l))) return lines.length;
  return -1;
}

/** Whether the screen ends like a prompt of `harness`, even one whose choices can't be read. */
export function looksLikePrompt(screen, harness) {
  const lines = screenLines(screen);
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  return findFooter(lines, end, harness?.prompt?.working) >= 0;
}

/** How many lines `texts` take when each wraps at words within `chars` characters (a longer word breaks). */
export function wrappedLines(texts, chars) {
  let lines = 0;
  for (const text of texts) {
    let at = 0;
    lines++;
    for (const word of String(text).split(" ")) {
      if (at && at + 1 + word.length > chars) { lines++; at = 0; }
      at += (at ? 1 : 0) + word.length;
      while (at > chars) { lines++; at -= chars; }
    }
  }
  return lines;
}

/** What a preview belongs to: this question and the option the cursor is on. */
export function previewKey(prompt) {
  return `${prompt.sig}\u0000${prompt.options.find(o => o.selected)?.label ?? ""}`;
}

/**
 * The whole preview from a taller reading of the screen, when it's still the same question and option; null otherwise.
 */
export function fullPreview(harness, screen, shown) {
  const seen = parsePrompt(harness, screen);
  return seen?.preview && !seen.preview.hidden && previewKey(seen) === previewKey(shown) ? seen.preview.text : null;
}

/**
 * The prompt on an agent's screen, read the way its harness draws it. A harness whose prompts are boxed (Hermes), and a
 * program harns has no rules for, is also read for a menu drawn in a rounded box with nothing under it to say how to
 * choose (boxedMenu).
 */
export function parsePrompt(harness, screen) {
  const rules = harness?.prompt;
  return parseChoices(screen, rules ?? {}) ?? (!rules || rules.boxed ? boxedMenu(screen) : null);
}

const BOX_TOP = /^\s*╭/;
const BOX_BOTTOM = /^\s*╰─+╯\s*$/;
const BOX_OPTION = /^(?:[❯›>▸➤]\s+|\s*)\d+[.)]\s+\S/;

/**
 * The menu in the last rounded box on the screen (`╭ … ╰─╯`): the box's rows up to its last numbered option, read as a
 * prompt the usual way, its title and text above the options as the question. Hermes draws its approval this way
 * (`❯ 1. Allow once` … `4. Deny`, a description under them, and the keys to press outside the box). Null when the
 * last box holds no numbered list with one option selected.
 */
function boxedMenu(screen) {
  const lines = screen.replace(/\u00a0/g, " ").split("\n");
  let bottom = lines.length - 1;
  while (bottom >= 0 && !BOX_BOTTOM.test(lines[bottom])) bottom--;
  let top = bottom - 1;
  while (top >= 0 && bottom - top < 60 && !BOX_TOP.test(lines[top])) top--;
  if (bottom < 0 || top < 0 || !BOX_TOP.test(lines[top])) return null;
  const rows = lines.slice(top + 1, bottom).map(l => l.replace(/^\s*│ ?/, "").replace(/ ?│\s*$/, "").trimEnd());
  let last = rows.length - 1;
  while (last >= 0 && !BOX_OPTION.test(rows[last])) last--;
  if (last < 0) return null;
  return parseChoices(["─".repeat(8), ...rows.slice(0, last + 1), "enter to select"].join("\n"));
}

/**
 * The keys that act on one option: its number where the harness takes one, else arrows from the selected one and Enter.
 */
export function keysFor(harness, prompt, index) {
  const option = prompt.options[index];
  if (harness?.prompt?.byNumber) return option.next ? ["tab"] : [String(option.n)];
  if (option.next && option.hidden) return ["right"];
  return [...moves(prompt, index), "enter"];
}

/** The arrows from the selected option to one option. */
function moves(prompt, index) {
  const from = prompt.options.findIndex(o => o.selected);
  return Array(Math.abs(index - from)).fill(index > from ? "down" : "up");
}

/** Whether two readings of a prompt mean the same option, wherever a scrolled list puts it. */
export function sameOption(a, b) {
  return a.next ? Boolean(b.next) : a.input ? a.input === b.input : a.label === b.label;
}

/** The keys that put the cursor in a text row, ready for a typed answer. */
export function typedAnswer(harness, prompt, index) {
  const { byNumber, notes } = harness?.prompt ?? {};
  const to = byNumber ? [String(prompt.options[index].n)] : moves(prompt, index);
  if (prompt.options[index].input === "chat") return { before: [...to, "enter"] };
  return { before: notes ? [...to, "tab"] : to };
}

/**
 * What a review page lists between two lines: its answers and any warning, or null on other pages. A question or an
 * answer too long for one line goes on in the indented lines under it, which are joined back on.
 */
function reviewOf(lines, top, bottom) {
  const from = lines.slice(top, bottom).findIndex(l => REVIEW_TITLE.test(l));
  if (from < 0 && !lines.slice(top, bottom + 1).some(l => REVIEW.test(l))) return null;
  const answers = [];
  let warning = "", into = null;
  for (const line of lines.slice(top, bottom)) {
    const asked = /^\s*●\s+(.+)$/.exec(line), given = /^\s*→\s+(.+)$/.exec(line), warned = /^\s*⚠\s*(.+)$/.exec(line);
    if (asked) { answers.push({ question: asked[1].trim(), answer: "" }); into = "question"; }
    else if (given && answers.length) { answers.at(-1).answer = given[1].trim(); into = "answer"; }
    else if (warned) { warning = warned[1].trim(); into = null; }
    else if (into && answers.length && /^\s+\S/.test(line) && !REVIEW.test(line)) answers.at(-1)[into] += ` ${line.trim()}`;
    else into = null;
  }
  return { answers, warning };
}

/** The steps in a prompt's tab row, each with whether it's answered. */
function stepsOf(tabs) {
  if (!tabs) return [];
  const bare = tabs.replace(/^←\s*/, "").replace(/\s*→$/, "").trim();
  return bare.split(/\s+(?=[□☐■☑☒✓✔])/).map(s => ({ label: s.replace(/^[□☐■☑☒✓✔]\s*/, ""), done: /^[■☑☒]/.test(s) }));
}

/**
 * A step's label as the colour reader gives it back, with only letters, digits, spaces and dashes: "Saved/Offline" is
 * "SavedOffline".
 */
export function stepName(label) {
  return label.replace(/[^\w\s-]/g, "").trim();
}

/**
 * The step a prompt is probably on when its colours can't be read (on Windows): next to the one it was on after ← or →
 * (`moved`), else the first one not answered (Submit once all are). `previous` is the label it was on, "" if unknown.
 */
export function guessStep(steps, previous, moved) {
  const at = steps.findIndex(s => s.label === previous);
  if (at >= 0 && (moved === "left" || moved === "right"))
    return steps[Math.max(0, Math.min(steps.length - 1, at + (moved === "left" ? -1 : 1)))].label;
  return (steps.find(s => !s.done) ?? steps.at(-1))?.label ?? "";
}

/**
 * The menu a prompt on screen offers, read up from its footer: its question, tabs and steps, and its options (number,
 * label, description, which is selected, checked or answered, and which take typed text), or null if it isn't one.
 * `byNumber` takes a menu answered by number, with no cursor; `columns` splits a row's description off at a wide gap.
 * Rows below the cursor, read first, look like descriptions until the cursor's row shows their indent: those at an
 * option's indent are options (agy's "> Yes, I trust this folder" / "  No, exit"), and a real description sits deeper.
 */
export function parseChoices(shown, { byNumber = false, columns = false, working } = {}) {
  const { screen, preview } = pullPreview(shown);
  const lines = screenLines(screen);
  const RULE = /^\s*[─━═]{8,}\s*$/;
  const SOFT_RULE = /^\s*[╌┄┈-]{8,}\s*$/;
  const CURSOR = /^(\s*)([❯›>▸➤])\s+(\S.*)$/;
  const NUMBERED = /^(\s*)(?:[❯›>▸➤]\s+)?(\d+)[.)]\s+(.+)$/;
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  const footer = findFooter(lines, end, working);
  if (footer < 0) return null;
  let y = footer - 1;
  let more = false;
  while (y >= 0 && (!lines[y].trim() || RULE.test(lines[y]) || /^\s*[↓↑]\s*$/.test(lines[y]))) { if (/↓/.test(lines[y])) more = true; y--; }
  const block = [];
  let numbered = null;
  for (; y >= 0 && footer - y < 40; y--) {
    const line = lines[y];
    const n = NUMBERED.exec(line), c = CURSOR.exec(line);
    if (numbered === null && preview && CHAT_ROW.test(line.replace(/^\s*[❯›>▸➤]?\s*/, ""))) { block.unshift({ y, line, chat: true }); continue; }
    if (numbered === null && preview && RULE.test(line)) continue;
    if (numbered !== false && NEXT_ROW.test(line)) { numbered = true; block.unshift({ y, line, next: true }); continue; }
    if (numbered !== false && n) { numbered = true; block.unshift({ y, line }); continue; }
    if (numbered === true && RULE.test(line)) continue;
    if (numbered === null && c) {
      for (const b of block) if (b.desc && /^(\s*)\S/.exec(b.line)?.[1].length === c[1].length + 2) delete b.desc;
      numbered = false; block.unshift({ y, line }); continue;
    }
    if (numbered === false && block.length) {
      const col = CURSOR.exec(block.find(b => CURSOR.test(b.line))?.line ?? "")?.[1].length;
      const text = /^(\s*)(\S.*)$/.exec(line);
      if (c || (text && col != null && text[1].length === col + 2)) { block.unshift({ y, line }); continue; }
      break;
    }
    if (!line.trim() || /^\s{2,}\S/.test(line)) { block.unshift({ y, line, desc: true }); continue; }
    break;
  }
  while (block[0]?.desc) block.shift();
  const options = [];
  for (const b of block) {
    if (b.desc) {
      if (preview && options.length && /^\s{0,4}\S/.test(b.line)) options.at(-1).label += ` ${b.line.trim()}`;
      else if (options.length && b.line.trim()) options.at(-1).desc.push(b.line.trim());
      continue;
    }
    const n = NUMBERED.exec(b.line), c = CURSOR.exec(b.line);
    const selected = Boolean(c) || /^\s*[❯›>▸➤]/.test(b.line);
    if (b.next) { options.push({ n: null, label: "Next", desc: [], selected, next: true }); continue; }
    if (b.chat) { options.push({ n: null, label: b.line.replace(/^\s*[❯›>▸➤]?\s*/, "").trim(), desc: [], selected, input: "chat" }); continue; }
    const text = (n ? n[3] : c ? c[3] : b.line.trim()).trim();
    const box = CHECKBOX.exec(text);
    const [written, ...desc] = columns ? text.split(/\s{2,}/) : [box ? box[2] : text];
    const answered = /\s[✔✓]$/.test(written), label = written.replace(/\s[✔✓]$/, "");
    const input = TEXT_ROW.test(label) ? "text" : CHAT_ROW.test(label) ? "chat" : undefined;
    options.push({ n: n ? Number(n[2]) : options.length + 1, label, desc, selected, answered, ...(box ? { checked: box[1] !== " " } : {}), ...(input ? { input } : {}) });
  }
  if (options.at(-1)?.input === "chat" && options.at(-1).selected && preview) for (const o of options.slice(0, -1)) o.selected = false;
  const multi = options.some(o => o.checked !== undefined);
  if (more && !options.some(o => o.next || TEXT_ROW.test(o.label))) {
    options.push({ n: null, label: "Type something", desc: [], selected: false, input: "text", hidden: true, ...(multi ? { checked: false } : {}) });
    if (multi) options.push({ n: null, label: "Next", desc: [], selected: false, next: true, hidden: true });
  }
  const beforeNext = options[options.findIndex(o => o.next) - 1];
  if (beforeNext?.checked !== undefined && !beforeNext.hidden) {
    beforeNext.input = "text";
    beforeNext.typed = TEXT_ROW.test(beforeNext.label) ? "" : beforeNext.label;
  }
  if (byNumber && multi && !options.some(o => o.next)) options.push({ n: null, label: "Next", desc: [], selected: false, next: true });
  if (options.length < 2 || (!byNumber && options.filter(o => o.selected).length !== 1)) return null;
  const question = [];
  const asked = [];
  let tabs = null;
  for (let q = (block[0]?.y ?? footer) - 1, blanks = 0, whole = false; q >= 0 && question.length + asked.length < 16; q--) {
    const line = lines[q];
    if (RULE.test(line)) break;
    if (SOFT_RULE.test(line)) { whole = asked.length > 0; continue; }
    if (/^\s*[•●⎿⏺]/.test(line) || /^\s*[❯›]\s/.test(line)) break;
    if (!line.trim()) { whole = asked.length > 0; if (++blanks >= 2 && asked.length) break; continue; }
    blanks = 0;
    if (/^\s*Tip:/.test(line) || /^\s*[↑↓]\s*$/.test(line) || /^\s*[☐☒☑]\s+\S[^.?!]*$/.test(line)) continue;
    (whole ? question : asked).unshift(line.trim());
  }
  if (/^Question \d+\/\d+/.test(asked[0] ?? "")) tabs = asked.shift();
  question.push(asked.join(" "));
  let top = block[0].y;
  for (let q = block[0].y - 1; q >= 0 && block[0].y - q < 26; q--) {
    if ((STEP_ROW.test(lines[q]) && lines[q].trim().split(/\s{2,}/).length > 2) || CUT_STEP_ROW.test(lines[q])) { tabs = lines[q].trim(); top = q + 1; question.splice(0, question.indexOf(tabs) + 1); break; }
  }
  const review = reviewOf(lines, top, block[0].y);
  if (review) question.splice(0, question.length, "Review your answers");
  const sig = JSON.stringify([question, multi ? "multi" : options.map(o => o.input ? "" : o.label)]);
  return { question, tabs, steps: stepsOf(tabs), review, options, multi, more, preview, sig };
}
