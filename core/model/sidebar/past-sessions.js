/**
 * The sidebar's localStorage key keeping each machine's last list of sessions, as { machine key: { at, fullAt, limit, v, items } }:
 * the list it shows at once, and what delta refreshes merge into.
 */
export const PAST_STORE = "past";

/** How many sessions each machine lists, and how often a full reconcile runs (ms). */
export const PAST_PER_MACHINE = 2000;
export const PAST_FULL_MS = 86400000;

/** The shape of what a machine's list holds, raised when past_sessions.py starts giving more, so lists are read anew. */
const PAST_VERSION = 5;

/** The key a machine's sessions are kept under: its name, or `@local` for this computer. */
export const pastKey = machine => machine ?? "@local";

/** How each harness reopens a session: the arguments after its program, from the session's id or log. */
const RESUME = {
  claude: s => ["--resume", s.id],
  codex: s => ["resume", s.id],
  pi: s => ["--session", s.path],
  opencode: s => ["--session", s.id],
  hermes: s => ["--resume", s.id],
  agy: s => ["--conversation", s.id],
  perplexity: s => ["computer", "--resume", s.id],
};

/** The harnesses Past sessions lists, by the program key herdr gives each, with the name people know it by. */
export const PAST_HARNESSES = { claude: "Claude Code", codex: "Codex", pi: "Pi", opencode: "OpenCode", hermes: "Hermes", agy: "Antigravity", perplexity: "Perplexity" };

/**
 * The `python3 -c` program that runs past_sessions.py's source (`source`, base64 of its UTF-8 text) on a machine, kept
 * to one line of plain characters so any shell carries it.
 */
export const listProgram = source => `import base64;exec(compile(base64.b64decode('${source}').decode('utf-8'),'past_sessions.py','exec'))`;

/**
 * A machine's list as past_sessions.py printed it, or null when the output isn't a list: the sessions it can reopen,
 * and the logs not written since the last read as { path, at } alone.
 */
export function parseListing(stdout) {
  try {
    const items = JSON.parse(String(stdout ?? "").trim() || "null");
    if (!Array.isArray(items)) return null;
    return items.filter(s => s && Number.isFinite(s.at) && (s.a ? RESUME[s.a] && s.id && s.cwd : s.path));
  } catch {
    return null;
  }
}

/**
 * How a session's log is told apart from every other machine's: the machine key and the log's path, its separators and
 * case evened out, as both the chat's reader and past_sessions.py may spell a Windows path either way.
 */
export const openKey = (machine, path) => {
  const p = String(path ?? "");
  return `${pastKey(machine)}|${(p.indexOf("\\") >= 0 ? p.replace(/\\/g, "/") : p).toLowerCase()}`;
};

/** Cached lowercased forward-slash path per kept session object so repeated openKey checks avoid string work. */
const normPaths = new WeakMap();
const sessionOpenKey = (machine, s) => {
  let p = normPaths.get(s);
  if (p === undefined) {
    const raw = String(s.path ?? "");
    p = (raw.indexOf("\\") >= 0 ? raw.replace(/\\/g, "/") : raw).toLowerCase();
    normPaths.set(s, p);
  }
  return `${pastKey(machine)}|${p}`;
};

/**
 * Number of closed past sessions across every machine, without computing titles or sorting: used by the sidebar's
 * pinned Past sessions trigger so agent-view renders stay well inside QuickJS's budget even with thousands of sessions.
 */
export function pastCount(kept, open) {
  let n = 0;
  const hasOpen = open && open.size > 0;
  const openMachines = hasOpen ? new Set([...open].map(k => k.slice(0, k.indexOf("|")))) : null;
  for (const [key, entry] of Object.entries(kept ?? {})) {
    const items = entry?.items;
    if (!items?.length) continue;
    if (!hasOpen || !openMachines.has(key)) { n += items.length; continue; }
    const machine = key === "@local" ? null : key;
    for (const s of items) if (!open.has(sessionOpenKey(machine, s))) n++;
  }
  return n;
}

/**
 * Where `machine`'s next read starts (past_sessions.py's `since`): the newest log time already kept from it, in that
 * machine's own clock, so only sessions written at or after it are read again; 0, reading everything, when nothing is
 * kept, it was kept under another limit or shape, or `now` is at least PAST_FULL_MS past the last full read.
 * @param {number | null} [now]
 */
export function sinceFor(kept, machine, now = null) {
  const entry = kept?.[pastKey(machine)];
  const current = entry?.limit === PAST_PER_MACHINE && entry.v === PAST_VERSION;
  if (!current || !entry.items?.length) return 0;
  if (now != null && now - (entry.fullAt ?? entry.at ?? 0) >= PAST_FULL_MS) return 0;
  return Math.max(...entry.items.map(s => s.at));
}

/** Whether two session records carry the same fields, so an unchanged delta need not rewrite storage or bust caches. */
const sameSession = (a, b) => Boolean(a && b) && a.a === b.a && a.id === b.id && a.title === b.title &&
  (a.prompt ?? "") === (b.prompt ?? "") && a.cwd === b.cwd && (a.start ?? null) === (b.start ?? null) && a.at === b.at && a.path === b.path;

/**
 * Whether merging `items` into `kept` for `machine` would change its kept items (new, updated, or pruned sessions).
 * Callers can skip rewriting storage and invalidating caches when a delta refresh returns nothing new.
 */
export function listingChanged(kept, machine, items, full = false) {
  const prev = kept?.[pastKey(machine)];
  const current = !full && prev?.limit === PAST_PER_MACHINE && prev.v === PAST_VERSION;
  if (!current) return true;
  if (!items.length) return false;
  const byPath = new Map((prev.items ?? []).map(s => [s.path, s]));
  for (const s of items) {
    const old = byPath.get(s.path);
    if (s.a) { if (!sameSession(old, s)) return true; }
    else if (old && old.at !== s.at) return true;
  }
  return false;
}

/**
 * `kept` (the PAST_STORE value) with `items` (parseListing's) merged into `machine`'s list, read at `at`: when `full`
 * is true (a `since = 0` read) or the prior entry had another limit or shape, `items` replaces the list and resets
 * `fullAt`; otherwise `items` upserts by `path` into what was kept (with legacy `{ path, at }` entries updating `at` in
 * place), keeping the newest PAST_PER_MACHINE.
 */
export function keepListing(kept, machine, items, at, full = false) {
  const prev = kept?.[pastKey(machine)];
  const current = !full && prev?.limit === PAST_PER_MACHINE && prev.v === PAST_VERSION;
  const merged = new Map(current ? (prev.items ?? []).map(s => [s.path, s]) : []);
  for (const s of items) {
    if (s.a) merged.set(s.path, s);
    else if (merged.has(s.path)) merged.set(s.path, { ...merged.get(s.path), at: s.at });
  }
  const list = [...merged.values()].sort((x, y) => y.at - x.at).slice(0, PAST_PER_MACHINE);
  const fullAt = current ? (prev.fullAt ?? prev.at ?? at) : at;
  return { ...(kept ?? {}), [pastKey(machine)]: { at, fullAt, limit: PAST_PER_MACHINE, v: PAST_VERSION, items: list } };
}

/** ASCII characters that can start a clean title, letting tidy skip the Unicode property regex on the common path. */
const LEAD_ASCII = /^[A-Za-z0-9(["'`</.~]/;

/** Spaces folded, and without the spinner or status glyphs an agent puts before a title. */
const tidy = text => {
  const s = String(text ?? "").trim();
  if (!s) return "";
  const flat = s.indexOf("\n") >= 0 || s.indexOf("\t") >= 0 || s.indexOf("\r") >= 0 || s.indexOf("  ") >= 0 ? s.replace(/\s+/g, " ") : s;
  return LEAD_ASCII.test(flat) ? flat : flat.replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}"'`</.~]+/u, "").trim();
};

/** File names that say nothing about the task: the folder holding such a brief names it. */
const PLAIN_BRIEF = /^(brief|task|readme|instructions|mission|plan|prompt)$/i;
const ECHO_BRIEF = /^read and follow\b/i;

/**
 * A first prompt, or a title a harness copied from one, as a name: hc's `<hc from="…">` wrapper off (cut short or
 * not), then a leading slash command, and "Read and follow <path>" as the brief's file name, or its folder's when the
 * file is only called brief or the like. Other text comes back on one line, as it was.
 */
export function promptName(text) {
  let s = tidy(text);
  if (!s) return "";
  if (s.startsWith("<hc ") || s.includes("</hc>")) s = s.replace(/^<hc from="[^>]*(>|$)/, "").replace(/<\/hc>/g, " ").trim();
  if (s.startsWith("/")) s = s.replace(/^\/[a-z][\w:-]*\s+/i, "");
  if (s.length < 16 || (s[0] !== "r" && s[0] !== "R")) return s;
  const path = /^read and follow (?:the (?:brief|instructions) (?:at|in) )?["'`]?([^\s"'`]*[\\/][^\s"'`]*|[^\s"'`]+\.md)/i.exec(s)?.[1];
  const parts = path?.replace(/[.,;:)]+$/, "").split(/[\\/]/).filter(Boolean) ?? [];
  if (!parts.length) return s;
  const file = parts.at(-1).replace(/\.\w+$/, "");
  return PLAIN_BRIEF.test(file) && parts.length > 1 ? parts.at(-2) : file;
}

/** The name a terminal was given: the rename harns keeps on it, else the name hc has for it. */
const givenName = t => tidy(t?.labels?.["harns.title"] || t?.name);

/**
 * What to call past session `s`, on the phone and the desktop alike: the name its terminal was given while it ran
 * (`given`, see noteLinks), else the harness's own title for it (`s.title`), else its first prompt as a name
 * (promptName), else its folder. A title that only echoes the instruction (agy's "Read And Follow Brief") gives way to
 * the brief's name from the prompt.
 */
export function pastTitle(s, given) {
  const named = tidy(given);
  if (named) return named;
  const own = promptName(s.title);
  if (own && !ECHO_BRIEF.test(own)) return own;
  const said = promptName(s.prompt);
  if (own) return said && !ECHO_BRIEF.test(said) ? said : own;
  return said || String(s.cwd ?? "").split(/[\\/]/).filter(Boolean).at(-1) || PAST_HARNESSES[s.a] || "";
}

/**
 * Every machine's kept sessions in one list, the last written first, each tagged with its `machine` (null for this
 * computer) and `offline` when that machine can't be reached now: `online` says which keys can. Sessions open as agents
 * now (`open`, a set of their openKey) are left out, and so are those not matching `query` (see matches). Each is
 * titled by pastTitle, with the names `links` noted for their terminals; the harness's own title stays as
 * `harnessTitle`.
 */
export function pastSessions(kept, online, open, query = "", links = null) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const names = new Map(Object.values(links ?? {}).filter(r => r.path && r.name).map(r => [openKey(r.m, r.path), r.name]));
  const all = Object.entries(kept ?? {}).flatMap(([key, entry]) => (entry?.items ?? []).map(s => {
    const machine = key === "@local" ? null : key;
    return { ...s, title: pastTitle(s, names.get(openKey(machine, s.path))), harnessTitle: s.title ?? "", machine, offline: !online.has(key), seen: entry.at };
  }));
  return all
    .filter(s => !open.has(openKey(s.machine, s.path)))
    .filter(s => matches(s, words))
    .sort((x, y) => y.at - x.at);
}

/** The sidebar's localStorage key keeping which terminal started which (LINKS), by terminal: see noteLinks. */
export const LINKS_STORE = "past.links";

/** How long a terminal's link is kept (a named one longer, as it names its session), and how soon after its terminal started a session must start to be its. */
const LINK_DAYS = 30, NAMED_DAYS = 365;
const MATCH_AFTER = 120000, MATCH_BEFORE = 5000;

/** A terminal's key: its address and when it started, as the chat's `herdr-chat.paths` keys it (`sessionKey`). */
export const termKey = t => `${t.address}@${t.created_ms ?? 0}`;

/** Turns a legacy `address:created` link key into the canonical `address@created` shape (`termKey`). */
const normKey = k => (k ? String(k).replace(/:(\d+)$/, "@$1") : k);

/** Merges two link records for the same terminal, letting `over` win while keeping fields only `base` had. */
const mergeLink = (base, over) => {
  const a = over.a ?? base.a, name = over.name ?? base.name, path = over.path ?? base.path;
  return { ...base, ...over, parent: over.parent ?? base.parent ?? null, ...(a ? { a } : {}), ...(name ? { name } : {}), ...(path ? { path } : {}) };
};

/** The machine an address is on: the part before its slash, or null for this computer. */
const machineOf = address => String(address).includes("/") ? String(address).split("/")[0] : null;

/** Normalized folder path for matching: forward slashes, no trailing slash, lowercased. */
const normDir = d => {
  const s = String(d ?? "");
  const p = s.indexOf("\\") >= 0 ? s.replace(/\\/g, "/") : s;
  let end = p.length;
  while (end > 0 && p.charCodeAt(end - 1) === 47) end--;
  return (end === p.length ? p : p.slice(0, end)).toLowerCase();
};

/**
 * `links` (the LINKS_STORE value, { terminal key: { m, cwd, created, parent, a?, name?, path? } }) with every live
 * terminal another one started (hc's `parent`) written down, and that parent too, so the sessions keep their nesting
 * once the terminals are gone; and every live agent terminal that was given a name (givenName), so its session keeps
 * it. `a` is the harness it runs. Links older than LINK_DAYS go, named ones after NAMED_DAYS. `terms` is herdr's
 * terminals(). Null when nothing changes.
 */
export function noteLinks(links, terms, now) {
  const next = {};
  let changed = false;
  const entries = Object.entries(links ?? {});
  for (const legacy of [true, false]) {
    for (const [k, r] of entries) {
      const nk = normKey(k), np = normKey(r.parent);
      if ((nk !== k) !== legacy) continue;
      if (nk !== k || np !== r.parent) changed = true;
      const normalized = np === r.parent ? r : { ...r, parent: np };
      next[nk] = next[nk] ? mergeLink(next[nk], normalized) : normalized;
    }
  }
  const live = new Map(terms.filter(t => t.state === "live").map(t => [t.address, t]));
  const harness = t => (PAST_HARNESSES[t.program?.key] ? t.program.key : null);
  const note = t => ({ m: machineOf(t.address), cwd: t.cwd, created: t.created_ms, parent: null, ...(harness(t) ? { a: harness(t) } : {}) });
  for (const t of live.values()) {
    const name = givenName(t), a = harness(t), own = termKey(t);
    if (name && a && (next[own]?.name !== name || next[own].a !== a)) { next[own] = { ...(next[own] ?? note(t)), a, name }; changed = true; }
    const parent = t.parent && live.get(t.parent);
    if (!parent) continue;
    const kid = termKey(t), up = termKey(parent);
    if (!next[up]) { next[up] = note(parent); changed = true; }
    if (next[kid]?.parent !== up) { next[kid] = { ...(next[kid] ?? note(t)), parent: up }; changed = true; }
  }
  for (const [k, r] of Object.entries(next)) if (now - r.created > (r.name ? NAMED_DAYS : LINK_DAYS) * 86400000) { delete next[k]; changed = true; }
  return changed ? next : null;
}

/** First index in `list` (sorted ascending by `start`) whose `start >= target`. */
function lowerBound(list, target) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].start < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * `links` with each terminal's session log found: the one the chat read for it (`known`, the `herdr-chat.paths` value,
 * by terminal key), else the session of its harness kept from its machine that started in its folder soonest after it,
 * within MATCH_AFTER, and isn't another terminal's; terminals are matched oldest first, so several started together
 * take their sessions in order. Kept sessions are bucketed by (machine, folder) and sorted by start time so matching
 * scales to thousands of kept sessions without scanning every pair. Null when nothing changes.
 */
export function matchLinks(links, kept, known) {
  const next = { ...(links ?? {}) };
  let changed = false;
  const taken = new Set(Object.values(next).filter(r => r.path).map(r => openKey(r.m, r.path)));
  const ordered = Object.entries(next).sort(([, x], [, y]) => x.created - y.created);
  const unmatched = [];
  const wantedMachines = new Set(), wantedDirs = new Set();
  let minCreated = Infinity, maxCreated = -Infinity;
  for (const [k, r] of ordered) {
    const exact = known?.[k]?.path ?? known?.[k.replace(":", "@")]?.path;
    if (exact && exact !== r.path) { next[k] = { ...r, path: exact }; taken.add(openKey(r.m, exact)); changed = true; continue; }
    if (!r.path && Number.isFinite(r.created)) {
      const mKey = pastKey(r.m), dirKey = `${mKey}\0${normDir(r.cwd)}`;
      unmatched.push([k, r, dirKey]);
      wantedMachines.add(mKey);
      wantedDirs.add(dirKey);
      if (r.created < minCreated) minCreated = r.created;
      if (r.created > maxCreated) maxCreated = r.created;
    }
  }
  if (!unmatched.length) return changed ? next : null;
  const minStart = minCreated - MATCH_BEFORE, maxStart = maxCreated + MATCH_AFTER;
  const buckets = new Map();
  for (const [mKey, entry] of Object.entries(kept ?? {})) {
    if (!wantedMachines.has(mKey)) continue;
    const machine = mKey === "@local" ? null : mKey;
    for (const s of entry?.items ?? []) {
      const start = s.start;
      if (!Number.isFinite(start) || start < minStart || start > maxStart) continue;
      const bk = `${mKey}\0${normDir(s.cwd)}`;
      if (!wantedDirs.has(bk)) continue;
      const ok = sessionOpenKey(machine, s);
      if (taken.has(ok)) continue;
      let bucket = buckets.get(bk);
      if (!bucket) { bucket = []; buckets.set(bk, bucket); }
      bucket.push({ s, ok, start });
    }
  }
  for (const bucket of buckets.values()) bucket.sort((x, y) => x.start - y.start);
  for (const [k, r, dirKey] of unmatched) {
    const bucket = buckets.get(dirKey);
    if (!bucket) continue;
    const min = r.created - MATCH_BEFORE, max = r.created + MATCH_AFTER;
    let best = null, bestDiff = Infinity;
    for (let i = lowerBound(bucket, min); i < bucket.length && bucket[i].start <= max; i++) {
      const entry = bucket[i];
      if ((r.a && entry.s.a !== r.a) || taken.has(entry.ok)) continue;
      const diff = Math.abs(entry.start - r.created);
      if (diff < bestDiff) { best = entry; bestDiff = diff; }
    }
    if (best) { next[k] = { ...r, path: best.s.path }; taken.add(best.ok); changed = true; }
  }
  return changed ? next : null;
}

/** Cached lowercase search haystacks per session object so keystrokes don't rebuild joined lowercase strings. */
const haystacks = new WeakMap();
const haystackOf = s => {
  let h = haystacks.get(s);
  if (h === undefined) {
    h = [s.given ?? "", s.title, s.harnessTitle ?? "", s.prompt, s.cwd, s.machine ?? "", PAST_HARNESSES[s.a]].join(" ").toLowerCase();
    haystacks.set(s, h);
  }
  return h;
};

/** Cached resolved display title per lazy session row, computed only for rows rendered on screen. */
const displayTitles = new WeakMap();

/** Resolved display title for a row produced by `pastListRows` (lazy) or `pastRows` (eager). */
export function displayTitle(s) {
  if (!s) return "";
  if (!("given" in s)) return s.title ?? "";
  let title = displayTitles.get(s);
  if (title === undefined) {
    title = pastTitle(s, s.given);
    displayTitles.set(s, title);
  }
  return title;
}

/** Whether session `s` matches every word of a search: in its name, harness title, first prompt, folder, machine or harness. */
const matches = (s, words) => {
  const text = haystackOf(s);
  return words.every(w => text.includes(w));
};

/**
 * Filters already-grouped `rows` (from `pastRows` or `pastListRows` with an empty query) by `query`: keeps a group
 * whose head matches whole and folded, and one where only sub-agents match with just those, opened (`opened`). Runs in
 * a single pass without rebuilding titles or groups, so typing in the search bar stays instant.
 */
export function filterPastRows(rows, query = "") {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.flatMap(r => {
    if (r.kind === "session") return matches(r.s, words) ? [r] : [];
    if (matches(r.head ?? r.live, words)) return [r];
    const kids = r.kids.filter(s => matches(s, words));
    return kids.length ? [{ ...r, kids, opened: true }] : [];
  });
}

/**
 * Single-pass grouped rows for a virtualized sidebar list: skips eager `pastTitle()` across thousands of off-screen
 * sessions (call `displayTitle(s)` only for visible rows) while keeping `filterPastRows()` search results identical.
 */
export function pastListRows(kept, online, open, links, terms) {
  const records = links ?? {};
  const byLog = new Map();
  const live = new Map();
  for (const t of terms) if (t.state === "live") live.set(termKey(t), t);
  const groups = new Map();
  const group = key => {
    let g = groups.get(key);
    if (!g) { g = { kind: "group", key, head: null, live: null, kids: [], running: 0, at: 0, opened: false }; groups.set(key, g); }
    return g;
  };
  const root = k => { const seen = new Set(); while (records[k]?.parent && records[records[k].parent] && !seen.has(k)) { seen.add(k); k = records[k].parent; } return k; };
  for (const [k, r] of Object.entries(records)) {
    if (r.path) byLog.set(openKey(r.m, r.path), k);
    if (r.parent && live.has(k)) group(root(k)).running++;
  }
  const hasOpen = open && open.size > 0;
  const hasLinks = byLog.size > 0;
  const rows = [], solo = [];
  for (const [key, entry] of Object.entries(kept ?? {})) {
    const items = entry?.items;
    if (!items?.length) continue;
    const machine = key === "@local" ? null : key;
    const offline = !online.has(key);
    const seen = entry.at;
    for (const s of items) {
      const ok = hasOpen || hasLinks ? sessionOpenKey(machine, s) : "";
      if (hasOpen && open.has(ok)) continue;
      const k = hasLinks ? byLog.get(ok) : undefined;
      const rec = k ? records[k] : null;
      const item = { ...s, given: rec?.name, machine, offline, seen };
      if (rec?.parent) group(root(k)).kids.push(item);
      else solo.push({ s: item, k });
    }
  }
  for (const { s, k } of solo) {
    const g = k && groups.get(k);
    if (g?.kids.length) g.head = s;
    else rows.push({ kind: "session", s, at: s.at });
  }
  let keptByPath = null;
  for (const [key, g] of groups) {
    if (!g.kids.length) continue;
    if (g.kids.length > 1) g.kids.sort((x, y) => y.at - x.at);
    const term = live.get(key);
    if (!g.head && term) {
      const r = records[key];
      if (r?.path && !keptByPath) {
        keptByPath = new Map();
        for (const e of Object.values(kept ?? {})) for (const s of e?.items ?? []) keptByPath.set(normDir(s.path), s);
      }
      const own = r?.path && keptByPath?.get(normDir(r.path));
      const title = givenName(term) || r?.name || (own ? pastTitle(own) : promptName(term.title) || term.address);
      g.live = { address: term.address, title, harnessTitle: own?.title, prompt: own?.prompt, a: own?.a, machine: machineOf(term.address), cwd: r?.cwd };
    }
    if (!g.head && !g.live) { for (const kid of g.kids) rows.push({ kind: "session", s: kid, at: kid.at }); continue; }
    let maxAt = g.head?.at ?? 0;
    for (const kid of g.kids) if (kid.at > maxAt) maxAt = kid.at;
    g.at = maxAt;
    rows.push(g);
  }
  rows.sort((x, y) => y.at - x.at);
  return rows;
}

/**
 * Past sessions' rows, the last written first: each session on its own ({ kind: "session", s, at }), except sub-agents
 * (by `links`, see noteLinks), which go under the session that started them, or the one that started that, as one
 * group ({ kind: "group", key, head, live, kids, running, at, opened }). `head` is that session when it's closed; while
 * it runs, `live` is its terminal ({ address, title }) instead, titled by pastTitle's rule; when it's neither (not
 * kept), its sub-agents stand alone. `running` counts its sub-agents still live, and `at` is the latest of them all.
 * Searching keeps a group whose head matches whole and folded, and one where only sub-agents match with just those,
 * opened (`opened`). `terms` is herdr's terminals(); `kept`, `online` and `open` are as for pastSessions. Optional
 * `closed` reuses an already-computed `pastSessions(kept, online, open, "", links)` array.
 */
export function pastRows(kept, online, open, links, terms, query = "", closed = null) {
  const allClosed = closed ?? pastSessions(kept, online, open, "", links);
  const records = links ?? {};
  const byLog = new Map(Object.entries(records).filter(([, r]) => r.path).map(([k, r]) => [openKey(r.m, r.path), k]));
  const root = k => { const seen = new Set(); while (records[k]?.parent && records[records[k].parent] && !seen.has(k)) { seen.add(k); k = records[k].parent; } return k; };
  const live = new Map(terms.filter(t => t.state === "live").map(t => [termKey(t), t]));
  const groups = new Map();
  const group = key => {
    if (!groups.has(key)) groups.set(key, { kind: "group", key, head: null, live: null, kids: [], running: 0, at: 0, opened: false });
    return groups.get(key);
  };
  for (const [k, r] of Object.entries(records)) if (r.parent && live.has(k)) group(root(k)).running++;
  const rows = [], solo = [];
  for (const s of allClosed) {
    const k = byLog.get(openKey(s.machine, s.path));
    if (k && records[k].parent) group(root(k)).kids.push(s);
    else solo.push({ s, k });
  }
  for (const { s, k } of solo) {
    const g = k && groups.get(k);
    if (g?.kids.length) g.head = s;
    else rows.push({ kind: "session", s, at: s.at });
  }
  let keptByPath = null;
  for (const [key, g] of groups) {
    if (!g.kids.length) continue;
    const term = live.get(key);
    if (!g.head && term) {
      const r = records[key];
      if (r?.path && !keptByPath) {
        keptByPath = new Map();
        for (const e of Object.values(kept ?? {})) for (const s of e?.items ?? []) keptByPath.set(normDir(s.path), s);
      }
      const own = r?.path && keptByPath?.get(normDir(r.path));
      const title = givenName(term) || r?.name || (own ? pastTitle(own) : promptName(term.title) || term.address);
      g.live = { address: term.address, title, harnessTitle: own?.title, prompt: own?.prompt, a: own?.a, machine: machineOf(term.address), cwd: r?.cwd };
    }
    if (!g.head && !g.live) { rows.push(...g.kids.map(s => ({ kind: "session", s, at: s.at }))); continue; }
    g.at = Math.max(g.head?.at ?? 0, ...g.kids.map(s => s.at));
    rows.push(g);
  }
  rows.sort((x, y) => y.at - x.at);
  return filterPastRows(rows, query);
}

/** Midnight before `ms`, in local time. */
const dayStart = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * `sessions` (or pastRows' rows, newest first) under the day they were last written (`at`), by `now`: Today,
 * Yesterday, This week (the last 7 days), then Earlier. Only days with sessions are given, as [{ label, items }].
 */
export function dayGroups(sessions, now) {
  const today = dayStart(now), DAY = 86400000;
  const label = at => at >= today ? "Today" : at >= today - DAY ? "Yesterday" : at >= today - 6 * DAY ? "This week" : "Earlier";
  const groups = [];
  for (const s of sessions) {
    const l = label(s.at);
    if (groups.at(-1)?.label !== l) groups.push({ label: l, items: [] });
    groups.at(-1).items.push(s);
  }
  return groups;
}

/**
 * The command that reopens session `s`: the program as `known` (that machine's knownAgents()) starts it, its own
 * arguments kept, then the harness's resume arguments; the bare program when it isn't known there.
 */
export function resumeArgv(s, known) {
  const base = (known ?? []).find(k => k.key === s.a)?.run;
  return [...(base?.length ? base : [s.a]), ...RESUME[s.a](s)];
}
