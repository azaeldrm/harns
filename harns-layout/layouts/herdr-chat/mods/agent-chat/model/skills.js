/**
 * The skill or command being typed at the end of `text`: its start, trigger and query, or null. `/` only opens a
 * message; the others start any word.
 */
export function skillToken(text, triggers) {
  const m = /(?:^|\s)([^\s]+)$/.exec(text);
  if (!m) return null;
  const start = text.length - m[1].length, trigger = m[1][0];
  if (!triggers?.includes(trigger) || (trigger === "/" && start !== 0)) return null;
  return { start, trigger, query: m[1].slice(1) };
}

/** Whose it is, nearest first: the project's, the person's, or what came with the harness. */
function ownership(skill) {
  return skill.source === "project" ? 0 : skill.source === "personal" ? 1 : 2;
}

/**
 * The skills (or menu items) matching what's typed: name starts first, then names containing it, then descriptions; a
 * project's, then the person's own, then what came with the harness, each alphabetical. An item's `text` (what it puts
 * in the box) counts as its name too, so `/skill:om` or `/prompts:re` typed in full still finds it.
 */
export function matchSkills(skills, query, invoke = "") {
  const tail = invoke.slice(1);
  const typed = query.toLowerCase();
  const q = tail && typed.startsWith(tail) ? typed.slice(tail.length) : typed;
  const rank = s => {
    const name = s.name.toLowerCase(), text = (s.text ?? "").slice(1).toLowerCase();
    return name.startsWith(q) || (text && text.startsWith(typed)) ? 0 : name.includes(q) ? 1 : s.description.toLowerCase().includes(q) ? 2 : 3;
  };
  return skills.map(s => [rank(s), s]).filter(([r]) => r < 3)
    .sort((a, b) => a[0] - b[0] || ownership(a[1]) - ownership(b[1]) || a[1].name.localeCompare(b[1].name)).map(([, s]) => s);
}

/** The text with the token replaced by the skill as its harness takes it, ready for the rest of the message. */
export function withSkill(text, token, invoke, name) {
  return `${text.slice(0, token.start)}${invoke}${name} `;
}

/** The reader's S (skill) and C (command) lines as items. */
export function parseSkills(stdout) {
  return stdout.split("\n").filter(l => l.startsWith("S|") || l.startsWith("C|")).map(l => {
    const [kind, name, description = "", source = ""] = l.split("|").map(decodeURIComponent);
    return { name, description, source, kind: kind === "C" ? "command" : "skill" };
  });
}

/** The reader's W (where the harness runs: "container", …) lines as tags. */
export function parseWhere(stdout) {
  return stdout.split("\n").filter(l => l.startsWith("W|")).map(l => decodeURIComponent(l.slice(2)));
}

/** What opens a harness's menu: its skills' triggers, and `/` (at a message's start) for its commands. */
export function menuTriggers(h) {
  const t = new Set(h?.skills?.triggers ?? []);
  if (h?.commands) t.add("/");
  return [...t];
}

/**
 * Everything a harness's menu offers, each with the `text` it puts in the box: the commands a project or the person
 * added, the skills (as the harness runs them), then the harness's own commands, less those that can't work where it
 * runs (`where`, the reader's W tags; `commands.notIn`). One text is offered once, the nearest owner's.
 */
export function menuItems(h, read = [], where = []) {
  const left = new Set(where.flatMap(w => h?.commands?.notIn?.[w] ?? []));
  const items = [], seen = new Set();
  const add = it => { if (!seen.has(it.text)) { seen.add(it.text); items.push(it); } };
  for (const c of read) if (c.kind === "command") add({ ...c, text: `/${c.name}` });
  if (h?.skills) for (const s of read) if (s.kind !== "command") add({ ...s, kind: "skill", text: `${h.skills.invoke}${s.name}` });
  for (const [name, description] of h?.commands?.builtin ?? []) if (!left.has(name)) add({ name, description, source: "built-in", kind: "command", text: `/${name}` });
  return items;
}

/**
 * The menu for what's typed: null when it's closed, else the token and its matching items. Skills show for their
 * harness's triggers; commands for `/`.
 */
export function menuFor(h, items, text) {
  const token = skillToken(text, menuTriggers(h));
  if (!token) return null;
  const skillsHere = h?.skills?.triggers?.includes(token.trigger);
  const shown = items.filter(it => it.kind === "command" ? token.trigger === "/" : skillsHere);
  const matches = matchSkills(shown, token.query, h?.skills?.invoke ?? "");
  return matches.length ? { token, items: matches } : null;
}

/** Whether `text` is already item `item` of a `/` menu typed in full, so Enter can send it rather than insert it. */
export function typedInFull(text, item) {
  return text.startsWith("/") && text.trim() === item?.text;
}

/** Whether a message is a command that asks which past session to open, in a harness whose screen can't be judged. */
export function picksSession(text) {
  return /^\/(resume|sessions)\s*$/.test(text);
}

/** The text with the token replaced by the chosen item, ready for the rest of the message. */
export function withItem(text, token, item) {
  return `${text.slice(0, token.start)}${item.text} `;
}

/** The reader's arguments that list a harness's skills and added commands (with `--app`, `--pid`, `--cwd`, `--known`). */
export function menuArgs(h) {
  const args = [];
  if (h?.skills) { const { user, project, skip } = h.skills; args.push("--skills", JSON.stringify({ user, project, skip })); }
  if (h?.commands) { const { builtin, notIn, ...found } = h.commands; args.push("--commands", JSON.stringify(found)); }
  return args;
}
