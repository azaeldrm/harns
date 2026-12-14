import { withCopyRows, splitCode, digestRows } from "./model/transcript.js";
import { applyRead } from "./model/session.js";
import { fileLinks } from "./model/links.js";
import { splitDiagrams } from "./diagram-copy.js";

/** How long a slice of preparing a conversation may run, in ms: herdr stops a render after 50, anything else after 500. */
const SLICE_MS = 12;

/** One message's rows: its diagrams and code blocks split out, or a response's file links on its copy row. */
function pieces(m) {
  if (m.kind === "copy" && !m.prompt) {
    const files = fileLinks(m.text);
    return [files.length ? { ...m, files } : m];
  }
  const parts = m.kind === "message" && m.role !== "user" && m.text?.includes("```mermaid") ? splitDiagrams(m.text) : null;
  const split = parts ? parts.flatMap(p => p.kind === "diagram" ? [{ kind: "diagram", text: p.text }, { kind: "diagram-tools", text: p.text }] : [{ ...m, text: p.text }]) : [m];
  return split.flatMap(r => {
    const code = r.kind === "message" && r.role !== "user" && r.text?.includes("```") ? splitCode(r.text) : null;
    return code ? code.map(c => c.kind === "code" ? c : { ...r, text: c.text }) : [r];
  });
}

/**
 * `messages` as session `s`'s rows (copy rows added, diagrams and code blocks split out), kept on the session and
 * rebuilt only when the messages change: a read with nothing new keeps the same array, so most redraws reuse the last
 * rows and their row objects.
 */
export function chatRows(s, messages, working) {
  const c = s.rows;
  if (c && c.messages === messages && c.working === working) return c.rows;
  const rows = withCopyRows(messages, working).flatMap(pieces);
  s.rows = { messages, working, rows };
  return rows;
}

/**
 * Applies the reader's `update` to a copy of session `s`, its rows and their digests made in slices with `pause()`
 * between them: for a long conversation that is more than one render may take. Returns { changed, commit }; until
 * `commit()` the session is as it was, so what is drawn meanwhile is the conversation before the update.
 */
export async function preparedRead(s, update, working, pause, sliceMs = SLICE_MS) {
  const next = { ...s, raw: [...s.raw], calls: new Map(s.calls) };
  const changed = applyRead(next, update);
  if (next.messages !== s.messages) {
    let since = Date.now();
    const rest = async () => { if (Date.now() - since > sliceMs) { await pause(); since = Date.now(); } };
    const rows = [];
    for (const m of withCopyRows(next.messages, working)) { rows.push(...pieces(m)); await rest(); }
    next.digests = await digestRows(rows, s.digests, rest);
    next.rows = { messages: next.messages, working, rows };
  }
  return { changed, commit: () => { Object.assign(s, next); } };
}
