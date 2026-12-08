import type { HostKey } from "@/stores/machines";
import { base64TextStream } from "@/services/base64";
import { background } from "@/services/background";

type Ssh = typeof import("harns-ssh").HarnsSsh;

/** Runs one command over a fresh pinned link and returns what it printed (stdout), as text. */
export async function execOnce(ssh: Ssh, target: { host: string; port: number; user: string; hostKey: Pick<HostKey, "alg" | "key"> }, command: string, timeoutMs = 20_000): Promise<string> {
  const id = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  let out = "";
  const text = base64TextStream(); // a character may straddle two SSH packets
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => { done(); background(ssh.close(id)); reject(Object.assign(new Error("timed out"), { code: "timeout" })); }, timeoutMs);
    const data = ssh.addListener("onData", (e) => { if (e.id === id) out += text.read(e.data); });
    const closed = ssh.addListener("onClosed", (e) => { if (e.id === id) { done(); resolve(out + text.end()); } });
    function done() { clearTimeout(timer); data.remove(); closed.remove(); }
    ssh.openLink(id, target.host, target.port, target.user, target.hostKey.alg, target.hostKey.key, command).catch((err) => { done(); reject(err); });
  });
}
