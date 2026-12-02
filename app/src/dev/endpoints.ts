
export type Endpoint = { host: string; port: number };

/**
 * Where the cloud emulator reaches each machine: scripts/dev-forward.sh on homelab-compute forwards these localhost
 * ports to the machines' SSH, and the emulator sees homelab-compute's localhost as 10.0.2.2. The dev guard is written
 * out in this file rather than imported (Metro folds __DEV__ and EXPO_PUBLIC_* only within a file), so a release build
 * drops both; app/scripts/release-check.sh greps for them.
 */
const DEV = __DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1";
export const DEV_ENDPOINTS: Readonly<Record<string, number>> = DEV
  ? {
      homelab: 2201,
      "homelab-compute": 2202,
      "homelab-media": 2203,
      "harns-test": 2222, // dev/test-sshd: the throwaway password-once target
    }
  : {};
export const EMULATOR_HOST = DEV ? "10.0.2.2" : "";

/** How to reach a machine by its name: over Tailscale on port 22, or through the dev forwarder in debug builds. */
export function endpointFor(name: string, dev: boolean = DEV): Endpoint {
  const port = dev ? DEV_ENDPOINTS[name] : undefined;
  return port ? { host: EMULATOR_HOST, port } : { host: name, port: 22 };
}

/** Debug builds may skip the "is Tailscale on" check (the cloud emulator has no tailnet). */
export function assumeTailnet(dev: boolean = DEV): boolean {
  return dev;
}
