#!/usr/bin/env node
// Dev-only TCP forwarder so the Expo cloud emulator (which reaches only allowed localhost ports, none below 1024) can
// SSH to the homelab machines: 127.0.0.1:2201 → homelab:22, 2202 → homelab-compute:22, 2203 → homelab-media:22.
// Binds to 127.0.0.1 only. Run through scripts/dev-forward.sh (start | stop | status).
import net from "node:net";

export const FORWARDS = [
  { port: 2201, host: "homelab", target: 22 },
  { port: 2202, host: "homelab-compute", target: 22 },
  { port: 2203, host: "homelab-media", target: 22 },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const f of FORWARDS) {
    net.createServer((client) => {
      const upstream = net.connect(f.target, f.host);
      client.pipe(upstream).pipe(client);
      const end = () => { client.destroy(); upstream.destroy(); };
      client.on("error", end); upstream.on("error", end);
    }).listen(f.port, "127.0.0.1", () => console.log(`127.0.0.1:${f.port} → ${f.host}:${f.target}`));
  }
}
