import { DEV_ENABLED } from "./flags";

export type Endpoint = { host: string; port: number };

/**
 * Where the cloud emulator reaches each machine: scripts/dev-forward.sh on homelab-compute forwards these localhost
 * ports to the machines' SSH, and the emulator sees homelab-compute's localhost as 10.0.2.2. Both are guarded by
 * DEV_ENABLED here, not only where they're used, so a release build folds them away (the release check greps for them).
 */
export const DEV_ENDPOINTS: Readonly<Record<string, number>> = DEV_ENABLED
  ? {
      homelab: 2201,
      "homelab-compute": 2202,
      "homelab-media": 2203,
      "harns-test": 2222, // dev/test-sshd: the throwaway password-once target
    }
  : {};
export const EMULATOR_HOST = DEV_ENABLED ? "10.0.2.2" : "";

/** How to reach a machine by its name: over Tailscale on port 22, or through the dev forwarder in debug builds. */
export function endpointFor(name: string, dev: boolean = DEV_ENABLED): Endpoint {
  const port = dev ? DEV_ENDPOINTS[name] : undefined;
  return port ? { host: EMULATOR_HOST, port } : { host: name, port: 22 };
}

/** Debug builds may skip the "is Tailscale on" check (the cloud emulator has no tailnet). */
export function assumeTailnet(dev: boolean = DEV_ENABLED): boolean {
  return dev;
}
