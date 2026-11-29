import status from "./fixtures/tailscale-status.json";
import { discover, parseSshConfig, parseTailscaleStatus } from "./discovery";

describe("discovery", () => {
  it("finds the hilltop-* machines by their tailnet (MagicDNS) names, with their online state", () => {
    const found = parseTailscaleStatus(JSON.stringify(status));
    // hilltop-hub's hostname is "hub"; its tailnet name is what the phone dials
    expect(found.map((f) => f.name).sort()).toEqual(["hilltop", "hilltop-hub", "hilltop-media", "hilltop-nas"]);
    expect(found.every((f) => typeof f.online === "boolean")).toBe(true);
  });
  it("reads hilltop-* hosts from ssh config, skipping patterns", () => {
    expect(parseSshConfig("Host hilltop\n  HostName 1.2.3.4\nHost *\nHost hilltop-media hilltop-x?\nHost github.com\n").map((f) => f.name)).toEqual(["hilltop", "hilltop-media"]);
  });
  it("leaves out machines already added, and doesn't list one twice", () => {
    const found = discover(JSON.stringify(status), "Host hilltop-media\nHost hilltop-lab\n", ["hilltop-compute", "hilltop"]);
    expect(found.map((f) => f.name).sort()).toEqual(["hilltop-hub", "hilltop-lab", "hilltop-media", "hilltop-nas"]);
  });
  it("garbage in, nothing out", () => {
    expect(parseTailscaleStatus("not json")).toEqual([]);
  });
});
