import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useState } from "react";
import { useLink } from "@/services/use-link";
import { background } from "@/services/background";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
/** Images past this aren't fetched for a preview (the message shows the name instead). */
export const MAX_PREVIEW_BYTES = 6 * 1024 * 1024;
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** A placed image's cache name: its machine, its terminal's folder under files/, and its name (the desktop's rule). */
export function previewName(machine: string, path: string): string {
  const clean = (s?: string) => String(s ?? "").replace(/[^A-Za-z0-9_-]/g, "-");
  const parts = path.split(/[\\/]/);
  return `${clean(machine) || "local"}~${clean(parts.at(-2))}~${(parts.at(-1) ?? "image").replace(/[^A-Za-z0-9._-]/g, "-")}`;
}

const dir = () => { const d = new Directory(Paths.cache, "sent"); if (!d.exists) d.create({ idempotent: true, intermediates: true }); return d; };
const cached = (machine: string, path: string) => new File(dir(), previewName(machine, path));

/** Keeps an image just sent from the phone as its preview, so its message shows it without fetching it back. */
export async function keepSent(machine: string, path: string, base64: string): Promise<void> {
  try { await cached(machine, path).write(base64, { encoding: "base64" }); } catch { /* the preview is fetched later instead */ }
}

const inflight = new Map<string, Promise<string | null>>();

/** The local file holding a placed image's preview, fetched from its machine once; null when it can't be. */
export function fetchPreview(conn: Conn, machine: string, path: string): Promise<string | null> {
  const f = cached(machine, path);
  if (f.exists && (f.size ?? 0) > 0) return Promise.resolve(f.uri);
  const key = `${machine}|${path}`;
  let p = inflight.get(key);
  if (!p) {
    const file = path.startsWith("~/") ? `"$HOME"/${q(path.slice(2))}` : q(path);
    const cmd = `f=${file}; [ "$(wc -c < "$f")" -le ${MAX_PREVIEW_BYTES} ] && cat "$f"`;
    p = conn.call("machine.exec", { argv: ["sh", "-c", cmd], timeout: 20 }, 30_000)
      .then(async (r) => {
        if (r?.code !== 0 || !r?.stdout) return null;
        await f.write(r.stdout, { encoding: "base64" });
        return f.uri;
      })
      .catch(() => null)
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/**
 * A placed image's preview for a message: undefined while it's fetched (or the machine isn't linked yet), the file's
 * uri, or null when there's none (gone, too big, not an image the machine still has).
 */
export function useSentImage(machine: string | undefined, path: string): string | null | undefined {
  const conn = useLink(machine);
  const [uri, setUri] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!machine) { setUri(null); return; }
    const f = cached(machine, path);
    if (f.exists && (f.size ?? 0) > 0) { setUri(f.uri); return; }
    if (!conn) return;
    let live = true;
    background(fetchPreview(conn, machine, path).then((u) => { if (live) setUri(u); }));
    return () => { live = false; };
  }, [machine, path, conn]);
  return uri;
}
