import status from "./fixtures/tailscale-status.json";
import { discover, parseSshConfig, parseTailscaleStatus } from "./discovery";

describe("discovery", () => {
  it("finds the homelab-* machines by their tailnet (MagicDNS) names, with their online state", () => {
    const found = parseTailscaleStatus(JSON.stringify(status));
    // homelab-haos's hostname is "homeassistant"; its tailnet name is what the phone dials
    expect(found.map((f) => f.name).sort()).toEqual(["homelab", "homelab-haos", "homelab-media", "homelab-nas"]);
    expect(found.every((f) => typeof f.online === "boolean")).toBe(true);
  });
  it("reads homelab-* hosts from ssh config, skipping patterns", () => {
    expect(parseSshConfig("Host homelab\n  HostName 1.2.3.4\nHost *\nHost homelab-media homelab-x?\nHost github.com\n").map((f) => f.name)).toEqual(["homelab", "homelab-media"]);
  });
  it("leaves out machines already added, and doesn't list one twice", () => {
    const found = discover(JSON.stringify(status), "Host homelab-media\nHost homelab-lab\n", ["homelab-compute", "homelab"]);
    expect(found.map((f) => f.name).sort()).toEqual(["homelab-haos", "homelab-lab", "homelab-media", "homelab-nas"]);
  });
  it("garbage in, nothing out", () => {
    expect(parseTailscaleStatus("not json")).toEqual([]);
  });
});
