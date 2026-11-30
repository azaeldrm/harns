/**
 * Links in chat, as the desktop opens them: web and mail addresses in the phone's browser or mail app; anything else a
 * reply links to (`/srv/x/STORY.md:12`, `<…/A B.md>`, `file:///…`, `web/main.js`) as a file of the session, opened in
 * Files (which places a relative path in the session's folder).
 */
export type LinkTarget = { kind: "web"; url: string } | { kind: "file"; path: string };

export function linkTarget(raw: string): LinkTarget | null {
  let s = String(raw ?? "").trim().replace(/^<(.*)>$/, "$1");
  if (!s || s.startsWith("#")) return null;
  if (/^(https?:|mailto:|tel:)/i.test(s)) return { kind: "web", url: s };
  if (/^file:/i.test(s)) s = s.replace(/^file:(\/\/[^/]*)?/i, "");
  else if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null; // another scheme the phone can't follow
  s = s.replace(/#.*$/, "").replace(/\?.*$/, "");
  try { s = decodeURIComponent(s); } catch { /* keep it as written */ }
  s = s.replace(/:\d+(?::\d+)?(?:-\d+)?$/, ""); // a line (and column) after the path; the file opens at its top
  return s && !s.endsWith("/") ? { kind: "file", path: s } : null;
}

/** Text with its bare web addresses picked out (trailing punctuation and an unmatched ")" left outside), in order. */
export function splitUrls(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) {
    let url = m[0].replace(/[.,;:!?]+$/, "");
    while (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1);
    const start = m.index!;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: url, url });
    at = start + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
