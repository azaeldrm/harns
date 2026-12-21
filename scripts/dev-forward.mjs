#!/usr/bin/env node
// Dev-only TCP forwarder so the Expo cloud emulator (which reaches only allowed localhost ports, none below 1024) can
// SSH to the machines in HARNS_DEV_MACHINES: 127.0.0.1:2201 → 1st host:22, 2202 → 2nd host:22, ... (at most 20).
// Binds to 127.0.0.1 only. Run through scripts/dev-forward.sh (start | stop | status).
import net from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BASE_PORT = 2201;
export const MAX_MACHINES = 20;

/** The localhost port of each machine in a comma-separated list, in its order. */
export function forwardsFor(raw = process.env.HARNS_DEV_MACHINES) {
  const hosts = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (hosts.length === 0) {
    throw new Error("HARNS_DEV_MACHINES is not set (comma-separated SSH host names, e.g. devbox,devbox-gpu)");
  }
  if (hosts.length > MAX_MACHINES) {
    throw new Error(`HARNS_DEV_MACHINES lists ${hosts.length} machines (at most ${MAX_MACHINES})`);
  }
  return hosts.map((host, i) => ({ port: BASE_PORT + i, host, target: 22 }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  let forwards;
  try {
    forwards = forwardsFor();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  for (const f of forwards) {
    net.createServer((client) => {
      const upstream = net.connect(f.target, f.host);
      client.pipe(upstream).pipe(client);
      const end = () => { client.destroy(); upstream.destroy(); };
      client.on("error", end); upstream.on("error", end);
    }).listen(f.port, "127.0.0.1", () => console.log(`127.0.0.1:${f.port} → ${f.host}:${f.target}`));
  }
}
