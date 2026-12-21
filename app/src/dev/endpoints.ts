
export type Endpoint = { host: string; port: number };

export const DEV_BASE_PORT = 2201;
export const DEV_MAX_MACHINES = 20;

/** Parses a comma-separated list of SSH host names (at most 20). */
export function parseDevMachines(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, DEV_MAX_MACHINES);
}

/**
 * Where the cloud emulator reaches each machine: scripts/dev-forward.sh on the dev host forwards these localhost
 * ports to the machines' SSH, and the emulator sees the host's localhost as 10.0.2.2. The dev guard and
 * EXPO_PUBLIC_* reads are written out in this file rather than imported (Metro folds __DEV__ and inlines
 * EXPO_PUBLIC_* only where written), so a release build drops all of it; app/scripts/release-check.sh and
 * scripts/release-bundle.mjs grep for them.
 */
const DEV = __DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1";

export const DEV_MACHINES: readonly string[] = DEV
  ? parseDevMachines(process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES)
  : [];

export const DEV_ENDPOINTS: Readonly<Record<string, number>> = DEV
  ? {
      ...Object.fromEntries(DEV_MACHINES.map((name, i) => [name, DEV_BASE_PORT + i])),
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
