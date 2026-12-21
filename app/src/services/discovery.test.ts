import status from "./fixtures/tailscale-status.json";
import { discover, parseSshConfig, parseTailscaleStatus } from "./discovery";

const json = JSON.stringify(status);
const names = (found: { name: string }[]) => found.map((f) => f.name);

describe("discovery", () => {
  it("finds the computers of a tailnet by their MagicDNS names, whatever they're called, and no phone, tablet or TV", () => {
    const found = parseTailscaleStatus(json);
    // hilltop-nas's hostname is "nas"; its tailnet name is what the phone dials
    expect(names(found).sort()).toEqual(["hilltop", "hilltop-media", "hilltop-nas", "macbook", "office-pc"]);
    expect(found.every((f) => typeof f.online === "boolean")).toBe(true);
  });
  it("reads ssh config hosts by the address to dial, skipping patterns", () => {
    const config = "Host box\n  HostName 192.0.2.4\n  User sam\nHost *\n  User x\nHost attic shed-?\nHost = lab\n  HostName=%h.example.net\n";
    expect(names(parseSshConfig(config))).toEqual(["192.0.2.4", "attic", "lab.example.net"]);
  });
  it("skips ssh config hosts that aren't machines harns could reach", () => {
    const config = "Host github.com\nHost work-git\n  HostName git.example.com\n  User git\nHost gh\n  HostName ssh.github.com\nHost vm\n  HostName 127.0.0.1\nHost jump\n  Port 2222\nMatch host attic\n  User git\nHost attic\n";
    expect(names(parseSshConfig(config))).toEqual(["attic"]);
  });
  it("leaves out machines already added, and doesn't list one twice", () => {
    const config = "Host hilltop-media\nHost media\n  HostName 100.64.0.5\nHost nas\n  HostName hilltop-nas.tailnet-example.ts.net\nHost attic\n";
    expect(names(discover(json, config, ["hilltop-compute", "hilltop"])).sort()).toEqual(["attic", "hilltop-media", "hilltop-nas", "macbook", "office-pc"]);
  });
  it("keeps a phone out when the ssh config names it too", () => {
    expect(names(discover(json, "Host robins-phone\n", []))).not.toContain("robins-phone");
  });
  it("lists the machines that are on first", () => {
    const online = discover(json, "", []).map((f) => f.online);
    expect(online).toEqual([true, true, true, false, false]);
  });
  it("garbage in, nothing out", () => {
    expect(parseTailscaleStatus("not json")).toEqual([]);
    expect(discover("null", "", [])).toEqual([]);
  });
});
