import { assumeTailnet, endpointFor } from "./endpoints";

describe("dev endpoint map", () => {
  it("maps homelab-compute to the dev forwarder in debug builds", () => {
    expect(endpointFor("homelab-compute", true)).toEqual({ host: "10.0.2.2", port: 2202 });
  });
  it("uses the machine's own name on port 22 in release builds", () => {
    expect(endpointFor("homelab-compute", false)).toEqual({ host: "homelab-compute", port: 22 });
  });
  it("falls back to the name for machines without a forward", () => {
    expect(endpointFor("homelab-nas", true)).toEqual({ host: "homelab-nas", port: 22 });
  });
  it("only skips the Tailscale check in debug builds", () => {
    expect(assumeTailnet(true)).toBe(true);
    expect(assumeTailnet(false)).toBe(false);
  });
});
