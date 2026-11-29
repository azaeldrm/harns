import { assumeTailnet, endpointFor } from "./endpoints";

describe("dev endpoint map", () => {
  it("maps hilltop-compute to the dev forwarder in debug builds", () => {
    expect(endpointFor("hilltop-compute", true)).toEqual({ host: "10.0.2.2", port: 2202 });
  });
  it("uses the machine's own name on port 22 in release builds", () => {
    expect(endpointFor("hilltop-compute", false)).toEqual({ host: "hilltop-compute", port: 22 });
  });
  it("falls back to the name for machines without a forward", () => {
    expect(endpointFor("hilltop-nas", true)).toEqual({ host: "hilltop-nas", port: 22 });
  });
  it("only skips the Tailscale check in debug builds", () => {
    expect(assumeTailnet(true)).toBe(true);
    expect(assumeTailnet(false)).toBe(false);
  });
});
