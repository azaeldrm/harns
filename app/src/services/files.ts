/** Files and changes on an agent's machine (SPEC §5.7, §6.1): read with file.read, git through machine.exec. */
type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
const decode = (b64?: string) => { if (!b64) return ""; return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); };

/** A path a reply names, made absolute against the session's folder (`web/main.js` → `/srv/code/trailhead/web/main.js`). */
export function resolvePath(cwd: string, path: string): string {
  const p = path.replace(/:\d+(:\d+)?$/, "");
  if (p.startsWith("/") || p.startsWith("~")) return p;
  const parts = [...cwd.replace(/\/+$/, "").split("/"), ...p.split("/")];
  const out: string[] = [];
  for (const s of parts) { if (s === "..") out.pop(); else if (s !== "." && s !== "") out.push(s); }
  return "/" + out.join("/");
}

export type Change = { path: string; status: string; added: number; removed: number };
export type DiffLine = { kind: "+" | "-" | " "; text: string; old?: number; new?: number };
export type Hunk = { header: string; lines: DiffLine[] };
export type Entry = { name: string; path: string; dir: boolean };

/** `git diff --numstat` + `git status --porcelain` as one list of changed files with their +/− counts. */
export function parseChanges(numstat: string, porcelain: string): Change[] {
  const counts = new Map<string, [number, number]>();
  for (const l of numstat.split("\n")) {
    const [a, r, ...p] = l.split("\t");
    if (p.length) counts.set(p.join("\t"), [Number(a) || 0, Number(r) || 0]);
  }
  const out: Change[] = [];
  for (const l of porcelain.split("\n")) {
    if (l.length < 4) continue;
    const status = l.slice(0, 2).trim() || "M";
    const path = l.slice(3).split(" -> ").pop()!;
    const [added, removed] = counts.get(path) ?? [0, 0];
    out.push({ path, status, added, removed });
  }
  return out;
}

/** One file's unified diff as hunks of +/−/context lines, each with its old and new line numbers. */
export function parseDiff(diff: string): Hunk[] {
  const hunks: Hunk[] = [];
  let oldNo = 0, newNo = 0;
  for (const l of diff.split("\n")) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (head) { hunks.push({ header: l, lines: [] }); oldNo = Number(head[1]); newNo = Number(head[2]); continue; }
    if (!hunks.length || !/^[+\- ]/.test(l) || l.startsWith("+++") || l.startsWith("---")) continue;
    const kind = l[0] as "+" | "-" | " ";
    const line: DiffLine = { kind, text: l.slice(1) };
    if (kind !== "+") line.old = oldNo++;
    if (kind !== "-") line.new = newNo++;
    hunks[hunks.length - 1].lines.push(line);
  }
  return hunks;
}

/** `ls -1Ap` output as entries: folders first, then files, by name; `.git` left out. */
export function parseListing(dir: string, out: string): Entry[] {
  const base = dir.replace(/\/+$/, "");
  const entries = out.split("\n").filter((n) => n && n !== ".git/").map((n) => {
    const isDir = n.endsWith("/");
    const name = isDir ? n.slice(0, -1) : n;
    return { name, path: `${base}/${name}`, dir: isDir };
  });
  return entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

/** A folder's entries on the agent's machine (the Files tab's lazy tree). */
export async function listDir(conn: Conn, dir: string): Promise<Entry[]> {
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", `cd ${q(dir)} && LC_ALL=C ls -1Ap`], timeout: 15 });
  if (r?.code !== 0) throw new Error(decode(r?.stderr).trim().split("\n").at(-1) || "Couldn't list the folder");
  return parseListing(dir, decode(r?.stdout));
}

export async function readFile(conn: Conn, path: string): Promise<string> {
  const r = await conn.call("file.read", { path, limit: 4000 });
  return r?.text ?? r?.content ?? "";
}

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The working tree's changes in `cwd`. Throws `{ code: "not_git" }` when it isn't a git repository, and an error with
 * git's message when reading fails, so a failure never shows as "no changes".
 */
export async function changes(conn: Conn, cwd: string): Promise<Change[]> {
  const script = `cd ${q(cwd)} || exit 3; git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 4; git diff HEAD --numstat && echo --- && git status --porcelain`;
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", script], timeout: 15 });
  if (r?.code === 4) throw Object.assign(new Error("Not a git repository"), { code: "not_git" });
  if (r?.code !== 0) throw new Error(decode(r?.stderr).trim().split("\n").at(-1) || `git failed (${r?.code ?? "no answer"})`);
  const [numstat, porcelain = ""] = decode(r?.stdout).split("---\n");
  return parseChanges(numstat, porcelain);
}

export async function fileDiff(conn: Conn, cwd: string, path: string): Promise<Hunk[]> {
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", `cd ${q(cwd)} && git diff HEAD -- ${q(path)} 2>/dev/null`], timeout: 15 });
  return parseDiff(decode(r?.stdout));
}

export async function pullRequest(conn: Conn, cwd: string): Promise<{ number: number; title: string; state: string; url: string } | null> {
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", `cd ${q(cwd)} && command -v gh >/dev/null && gh pr view --json number,title,state,url 2>/dev/null`], timeout: 20 });
  try { return JSON.parse(decode(r?.stdout)); } catch { return null; }
}
