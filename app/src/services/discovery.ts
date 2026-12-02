/** Other machines the first one knows (SPEC §5.1): its tailnet peers named homelab-*, and hosts in its ~/.ssh/config. */
export type Found = { name: string; online: boolean; os?: string; via: "tailnet" | "ssh-config" };

export function parseTailscaleStatus(json: string): Found[] {
  let d: { Peer?: Record<string, { HostName?: string; DNSName?: string; Online?: boolean; OS?: string }>; Self?: { HostName?: string } };
  try { d = JSON.parse(json); } catch { return []; }
  return Object.values(d.Peer ?? {})
    .map((p) => ({ name: (p.DNSName?.split(".")[0] || p.HostName || "").toLowerCase(), online: Boolean(p.Online), os: p.OS, via: "tailnet" as const }))
    .filter((p) => p.name.startsWith("homelab"));
}

export function parseSshConfig(text: string): Found[] {
  return text.split("\n")
    .map((l) => /^\s*Host\s+(.+)$/i.exec(l)?.[1].trim().split(/\s+/) ?? [])
    .flat()
    .filter((h) => h && !/[*?!]/.test(h) && h.startsWith("homelab"))
    .map((name) => ({ name, online: true, via: "ssh-config" as const }));
}

/** Tailnet peers first (they say online/offline), then config-only hosts; minus machines already added. */
export function discover(statusJson: string, sshConfig: string, added: string[]): Found[] {
  const seen = new Set(added);
  const out: Found[] = [];
  for (const f of [...parseTailscaleStatus(statusJson), ...parseSshConfig(sshConfig)]) {
    if (seen.has(f.name)) continue;
    seen.add(f.name);
    out.push(f);
  }
  return out;
}
