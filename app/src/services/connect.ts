import { endpointFor } from "@/dev/endpoints";
import type { Machine } from "@/stores/machines";
import { execOnce } from "./ssh-exec";

type Ssh = typeof import("harns-ssh").HarnsSsh;
export const DEFAULT_HC_PATH = "~/.local/bin/hc";
export const KEY_COMMENT = "harns";

/** How long before the one retry of a connection that dropped while connecting. */
export const RETRY_MS = 1500;

/**
 * Runs one SSH step, trying once more when the machine was unreachable: a phone's connection blips (Wi-Fi to mobile,
 * a tunnel hiccup) shouldn't fail adding a machine. Wrong passwords, changed host keys and the rest fail at once.
 */
export async function onceMore<T>(step: () => Promise<T>, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  try { return await step(); } catch (e) {
    if ((e as { code?: string }).code !== "unreachable") throw e;
    await wait(RETRY_MS);
    return step();
  }
}

/** Checks hc answers on the machine: `<hcPath> --version` → "hc 0.1.18". Throws { code: "hc_missing" } otherwise. */
export async function checkHc(ssh: Ssh, target: Parameters<typeof execOnce>[1], hcPath = DEFAULT_HC_PATH): Promise<string> {
  const out = (await execOnce(ssh, target, `${hcPath} --version 2>/dev/null || echo HC_MISSING`)).trim();
  if (!/^hc \d/.test(out)) throw Object.assign(new Error("hc isn't installed"), { code: "hc_missing" });
  return out;
}

/**
 * Adds a machine with its password, once (SPEC §5.1): pins its host key (trust on first use), installs harns's key,
 * checks key login and hc, and returns the machine to save. The password is passed through and kept nowhere.
 */
export async function connectWithPassword(ssh: Ssh, name: string, user: string, password: string): Promise<Machine> {
  const ep = endpointFor(name);
  const hostKey = await onceMore(() => ssh.probeHostKey(ep.host, ep.port));
  await onceMore(() => ssh.bootstrap(ep.host, ep.port, user, password, hostKey.alg, hostKey.key, KEY_COMMENT));
  await onceMore(() => checkHc(ssh, { ...ep, user, hostKey }));
  return { id: name, name, user, hostKey, hcPath: DEFAULT_HC_PATH, addedMs: Date.now() };
}

/** Debug builds: adds a machine whose authorized_keys already holds this app's key (scripts/dev-authorize-key.sh). */
export async function connectWithAuthorizedKey(ssh: Ssh, name: string, user: string): Promise<Machine> {
  const ep = endpointFor(name);
  const hostKey = await onceMore(() => ssh.probeHostKey(ep.host, ep.port));
  await onceMore(() => checkHc(ssh, { ...ep, user, hostKey }));
  return { id: name, name, user, hostKey, hcPath: DEFAULT_HC_PATH, addedMs: Date.now() };
}
