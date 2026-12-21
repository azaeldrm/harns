/** Other machines the first one knows (SPEC §5.1): its tailnet peers that can run hc, and hosts in its ~/.ssh/config. */
export type Found = { name: string; online: boolean; os?: string; via: "tailnet" | "ssh-config" };

type Peer = { HostName?: string; DNSName?: string; Online?: boolean; OS?: string; TailscaleIPs?: string[] };

/** The systems hc runs on, as Tailscale names them: phones, tablets and TVs are left out. */
const HC_SYSTEMS = new Set(["linux", "macos", "windows"]);

function peers(json: string): Peer[] {
  try { return Object.values((JSON.parse(json) as { Peer?: Record<string, Peer> } | null)?.Peer ?? {}); } catch { return []; }
}

const peerName = (p: Peer) => (p.DNSName?.split(".")[0] || p.HostName || "").toLowerCase();

export function parseTailscaleStatus(json: string): Found[] {
  return peers(json)
    .filter((p) => HC_SYSTEMS.has((p.OS ?? "").toLowerCase()) && peerName(p))
    .map((p) => ({ name: peerName(p), online: Boolean(p.Online), os: p.OS, via: "tailnet" as const }));
}

/**
 * Hosts of an ssh config, by the address the phone dials: a host's `HostName`, else its own name (an alias means nothing
 * off that machine). Patterns, git servers (`User git`, github.com and the like), this computer and other ports than 22,
 * the one harns uses, are left out.
 */
export function parseSshConfig(text: string): Found[] {
  const blocks: { hosts: string[]; options: Record<string, string> }[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*(\w+)(?:\s*=\s*|\s+)"?([^"#]+?)"?\s*(?:#.*)?$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "host") blocks.push({ hosts: m[2].split(/\s+/), options: {} });
    else if (key === "match") blocks.push({ hosts: [], options: {} });
    else if (blocks.length) blocks[blocks.length - 1].options[key] ??= m[2];
  }
  return blocks
    .filter((b) => b.options.user !== "git" && (b.options.port ?? "22") === "22")
    .flatMap((b) => b.hosts.filter((h) => !/[*?!]/.test(h)).map((h) => (b.options.hostname ?? h).replaceAll("%h", h).toLowerCase()))
    .filter((h) => !h.includes("%") && !/^(localhost|127\.|::1$)/.test(h) && !/(^|\.)(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)$/.test(h))
    .map((name) => ({ name, online: true, via: "ssh-config" as const }));
}

/** Tailnet peers first (they say online/offline), then config-only hosts; each once, minus machines already added. */
export function discover(statusJson: string, sshConfig: string, added: string[]): Found[] {
  // the same peer by its other names (its tailnet address or full MagicDNS name), as an ssh config often has it
  const names = new Map(peers(statusJson).flatMap((p) => [p.DNSName?.replace(/\.$/, ""), ...(p.TailscaleIPs ?? [])]
    .flatMap((other) => (other ? [[other.toLowerCase(), peerName(p)] as const] : []))));
  const called = (name: string) => names.get(name.toLowerCase()) ?? name.toLowerCase();
  const seen = new Set(added.map(called));
  const out: Found[] = [];
  const devices = new Set(peers(statusJson).map(peerName));
  for (const f of parseTailscaleStatus(statusJson)) {
    if (seen.has(f.name)) continue;
    seen.add(f.name);
    out.push(f);
  }
  for (const f of parseSshConfig(sshConfig)) {
    const name = called(f.name);
    // a peer not listed above is one hc doesn't run on
    if (seen.has(name) || devices.has(name)) continue;
    seen.add(name);
    out.push({ ...f, name });
  }
  return out.sort((a, b) => Number(b.online) - Number(a.online));
}
