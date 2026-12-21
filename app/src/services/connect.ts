import { endpointFor } from "@/dev/endpoints";
import type { Machine } from "@/stores/machines";
import { execOnce } from "./ssh-exec";

type Ssh = typeof import("harns-ssh").HarnsSsh;
/** Where hc's installer puts it. */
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

/** Where hc may be besides PATH, which over SSH often lacks these: its installer's folder, Homebrew's and the system's. */
const HC_PLACES = ['"$HOME/.local/bin/hc"', '"$(command -v hc)"', "/opt/homebrew/bin/hc", "/home/linuxbrew/.linuxbrew/bin/hc", "/usr/local/bin/hc", "/usr/bin/hc"];
/** Prints the first hc that answers: its path, then "hc 0.1.18". In sh, whatever the person's login shell is. */
export const FIND_HC = `sh -c 'for p in ${HC_PLACES.join(" ")}; do v=$("$p" --version 2>/dev/null) && echo "$p" && echo "$v" && exit; done; echo HC_MISSING'`;

/** Finds the hc that answers on a machine, as harns runs it from then on. Throws { code: "hc_missing" } when none does. */
export async function findHc(ssh: Ssh, target: Parameters<typeof execOnce>[1]): Promise<string> {
  const found = /^(\/\S+)\r?\nhc \d/m.exec(await execOnce(ssh, target, FIND_HC))?.[1];
  // the path goes unquoted into the link's command line
  if (!found || !/^[\w./@+-]+$/.test(found)) throw Object.assign(new Error("hc isn't installed"), { code: "hc_missing" });
  return found.endsWith("/.local/bin/hc") ? DEFAULT_HC_PATH : found;
}

/**
 * Adds a machine with its password, once (SPEC §5.1): pins its host key (trust on first use), installs harns's key,
 * checks key login and hc, and returns the machine to save. The password is passed through and kept nowhere.
 */
export async function connectWithPassword(ssh: Ssh, name: string, user: string, password: string): Promise<Machine> {
  const ep = endpointFor(name);
  const hostKey = await onceMore(() => ssh.probeHostKey(ep.host, ep.port));
  await onceMore(() => ssh.bootstrap(ep.host, ep.port, user, password, hostKey.alg, hostKey.key, KEY_COMMENT));
  const hcPath = await onceMore(() => findHc(ssh, { ...ep, user, hostKey }));
  return { id: name, name, user, hostKey, hcPath, addedMs: Date.now() };
}

/** Debug builds: adds a machine whose authorized_keys already holds this app's key (scripts/dev-authorize-key.sh). */
export async function connectWithAuthorizedKey(ssh: Ssh, name: string, user: string): Promise<Machine> {
  const ep = endpointFor(name);
  const hostKey = await onceMore(() => ssh.probeHostKey(ep.host, ep.port));
  const hcPath = await onceMore(() => findHc(ssh, { ...ep, user, hostKey }));
  return { id: name, name, user, hostKey, hcPath, addedMs: Date.now() };
}
