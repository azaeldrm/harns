/**
 * A link's path as written, cleaned but not resolved: angle brackets, `file://`, an anchor or query and a line
 * (`:12`, `:12:3`, `:12-20`) dropped, backslashes made forward; null when it isn't a file (a web address, an anchor, a
 * folder).
 */
export function linkPath(url) {
  let s = String(url ?? "").trim().replace(/^<(.*)>$/, "$1");
  if (!s || s.startsWith("#")) return null;
  if (/^file:/i.test(s)) s = s.replace(/^file:(\/\/[^/]*)?/i, "").replace(/^\/([a-z]:)/i, "$1");
  else if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return null;
  s = s.replace(/#.*$/, "").replace(/\?.*$/, "");
  try { s = decodeURIComponent(s); } catch {}
  s = s.replace(/\\/g, "/").replace(/:\d+(?::\d+)?(?:-\d+)?$/, "");
  return !s || s.endsWith("/") ? null : s;
}

/**
 * The file a link in a message points at, as an absolute path with forward slashes, or null when it isn't a file (a web
 * address, an anchor). Agents write absolute paths, in angle brackets when they hold a space and often with a line
 * after a colon (`</srv/Knowledge Base/BACKLOG.md:188>`), `file://` URLs, or paths relative to the session's folder
 * `cwd`; a line or `#L12` anchor is dropped, since the file opens at its top.
 */
export function fileLink(url, cwd) {
  const s = linkPath(url);
  if (!s) return null;
  const home = s.startsWith("~/");
  const absolute = home || s.startsWith("/") || /^[a-z]:\//i.test(s);
  if (!absolute && !cwd) return null;
  const parts = [];
  for (const p of (absolute ? s : `${String(cwd).replace(/\\/g, "/").replace(/\/$/, "")}/${s}`).split("/")) {
    if (p === "." || (p === "" && parts.length)) continue;
    if (p === "..") { if (parts.length > 1) parts.pop(); }
    else parts.push(p);
  }
  return parts.join("/") || null;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;
const IMAGE_EXT_SRC = "(?:png|jpe?g|gif|webp|svg)";
const PLACEHOLDER_PATH = /(?:^|\/)(?:\.{3}|…)(?:\/|$)|[*?]|<[^/\n>]+>|\{[^/\n}]+\}|\$(?:[A-Za-z_]\w*|\{[^}]+\})/;
const BACKTICK_IMAGE = new RegExp(
  `^(?:(?:\\/|~\\/|file:\\/\\/|[A-Za-z]:[\\\\/]|\\.\\.?\\/)[^\`\\n]+|[^\\s\`\\n]+[/\\\\][^\\s\`\\n]+)\\.${IMAGE_EXT_SRC}$`,
  "i",
);
const LINK_OR_IMAGE = new RegExp(
  "`([^`\\n]+)`"
  + `|!?\\[[^\\]\\n]*\\]\\((<[^>\\n]*>|[^)\\s]*)\\)`
  + `|(?<![\\w:/.-])((?:\\/|~\\/|file:\\/\\/\\/|[A-Za-z]:[\\\\/])[^\\s\`"'<>()[\\]]+\\.${IMAGE_EXT_SRC})(?![\\w/.-])`,
  "gi",
);

/** Whether `path` names an image file that harns can preview (PNG, JPEG, GIF, WebP or SVG). */
export function isImagePath(path) {
  return IMAGE_EXT.test(String(path ?? ""));
}

/**
 * The files a reply links to (`[label](url)`, `![alt](url)`, backticked image paths and bare absolute image paths,
 * fenced code blocks and non-image inline code left out), each once and in the order written, at most `limit` (as many
 * as fit on its copy row): `{ name, url }` (with `image: true` for image files) for the chips there. A link is a file
 * when fileLink reads it as one; a relative one is placed in the session's folder when it is clicked.
 */
export function fileLinks(text, limit = 4) {
  const out = [], seen = new Set();
  const prose = String(text ?? "").replace(/```[\s\S]*?```/g, "");
  for (const m of prose.matchAll(LINK_OR_IMAGE)) {
    let url = m[2] ?? m[3];
    if (m[1] !== undefined) {
      const code = m[1].trim();
      if (!BACKTICK_IMAGE.test(code)) continue;
      url = code;
    }
    const path = fileLink(url, "/");
    if (!path || PLACEHOLDER_PATH.test(path) || seen.has(path)) continue;
    seen.add(path);
    const entry = { name: path.split("/").pop(), url };
    if (isImagePath(path)) entry.image = true;
    out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Where a link in chat goes: web, mail and phone addresses to the browser (or mail app); anything else fileLink reads
 * as a file, as a path (a relative one kept relative, for the caller to place in the session's folder).
 */
export function linkTarget(raw) {
  const s = String(raw ?? "").trim().replace(/^<(.*)>$/, "$1");
  if (/^(https?:|mailto:|tel:)/i.test(s)) return { kind: "web", url: s };
  const path = linkPath(s);
  if (!path) return null;
  const absolute = path.startsWith("/") || /^[a-z]:\//i.test(path);
  return { kind: "file", path: (absolute ? fileLink(path) : null) ?? path };
}

/** Text with its bare web addresses picked out (trailing punctuation and an unmatched ")" left outside), in order. */
export function splitUrls(text) {
  const out = [];
  let at = 0;
  for (const m of String(text).matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) {
    let url = m[0].replace(/[.,;:!?]+$/, "");
    while (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1);
    const start = m.index;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: url, url });
    at = start + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
