/**
 * Large Python programs (the session reader is ~24 KB) kept on the machine instead of sent with every call: on a slow
 * phone link, re-sending the reader every 1.5 s filled the upload and starved everything sharing the SSH connection
 * (sends timed out, the terminal never loaded). The program is written once to ~/.cache/harns/<name>-<hash>.py; each
 * call then sends only its arguments. A missing or stale file (another version of harns, a cleared cache) is
 * rewritten and the call retried once.
 */
type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/** FNV-1a of the program, so a changed program gets a new file and an old harns keeps its own. */
export function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export const fileFor = (name: string, program: string) => `.cache/harns/${name}-${hashOf(program)}.py`;

/** The argv that runs the kept file with `args` (from the home folder; exit 97 when the file is missing). */
export function keptArgv(file: string, args: string[]): string[] {
  return ["sh", "-c", `f="$HOME/${file}"; [ -f "$f" ] || exit 97; exec python3 "$f" "$@"`, "sh", ...args];
}

/** The argv that writes the program to its file (whole or not at all). */
export function installArgv(file: string): string[] {
  return ["sh", "-c", `f="$HOME/${file}"; mkdir -p "$(dirname "$f")" && cat > "$f.tmp" && mv "$f.tmp" "$f"`];
}

/** UTF-8 text as base64 (machine.exec takes its input that way). */
const toBase64 = (text: string) => btoa(unescape(encodeURIComponent(text)));

const installed = new WeakMap<Conn, Set<string>>();

/** Runs a kept program with machine.exec: installs it first when this link hasn't yet, and again if it's gone. */
export async function execKept(conn: Conn, name: string, program: string, args: string[], timeout: number, timeoutMs: number): Promise<any> {
  const file = fileFor(name, program);
  const done = installed.get(conn) ?? new Set<string>();
  installed.set(conn, done);
  const install = async () => {
    const r = await conn.call("machine.exec", { argv: installArgv(file), input: toBase64(program), timeout: 20 }, 60_000);
    if (r?.code !== 0) throw Object.assign(new Error("couldn't keep the reader on the machine"), { code: "install" });
    done.add(file);
  };
  if (!done.has(file)) {
    // check first: the file may already be there from an earlier link
    const first = await conn.call("machine.exec", { argv: keptArgv(file, args), timeout }, timeoutMs);
    if (first?.code !== 97) { done.add(file); return first; }
    await install();
    return conn.call("machine.exec", { argv: keptArgv(file, args), timeout }, timeoutMs);
  }
  const r = await conn.call("machine.exec", { argv: keptArgv(file, args), timeout }, timeoutMs);
  if (r?.code !== 97) return r;
  done.delete(file);
  await install();
  return conn.call("machine.exec", { argv: keptArgv(file, args), timeout }, timeoutMs);
}
