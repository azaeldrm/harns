describe("dev endpoint map", () => {
  const prev = process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES;

  afterEach(() => {
    if (prev === undefined) delete process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES;
    else process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES = prev;
    jest.resetModules();
  });

  function load(raw?: string) {
    if (raw === undefined) delete process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES;
    else process.env.EXPO_PUBLIC_HARNS_DEV_MACHINES = raw;
    jest.resetModules();
    return require("./endpoints") as typeof import("./endpoints");
  }

  it("maps configured machines to 2201+n in debug builds and keeps harns-test on 2222", () => {
    const { endpointFor, DEV_MACHINES } = load("devbox, devbox-gpu");
    expect(DEV_MACHINES).toEqual(["devbox", "devbox-gpu"]);
    expect(endpointFor("devbox", true)).toEqual({ host: "10.0.2.2", port: 2201 });
    expect(endpointFor("devbox-gpu", true)).toEqual({ host: "10.0.2.2", port: 2202 });
    expect(endpointFor("harns-test", true)).toEqual({ host: "10.0.2.2", port: 2222 });
  });

  it("tolerates an unset EXPO_PUBLIC_HARNS_DEV_MACHINES while keeping harns-test", () => {
    const { endpointFor, DEV_MACHINES } = load(undefined);
    expect(DEV_MACHINES).toEqual([]);
    expect(endpointFor("harns-test", true)).toEqual({ host: "10.0.2.2", port: 2222 });
    expect(endpointFor("devbox", true)).toEqual({ host: "devbox", port: 22 });
  });

  it("caps configured machines at 20 so ports never collide with harns-test (2222)", () => {
    const list = Array.from({ length: 25 }, (_, i) => `devbox-${i + 1}`).join(",");
    const { DEV_MACHINES, DEV_ENDPOINTS, endpointFor } = load(list);
    expect(DEV_MACHINES).toHaveLength(20);
    expect(DEV_ENDPOINTS["devbox-20"]).toBe(2220);
    expect(endpointFor("devbox-21", true)).toEqual({ host: "devbox-21", port: 22 });
    expect(endpointFor("harns-test", true)).toEqual({ host: "10.0.2.2", port: 2222 });
  });

  it("uses the machine's own name on port 22 in release builds", () => {
    const { endpointFor } = load("devbox,devbox-gpu");
    expect(endpointFor("devbox-gpu", false)).toEqual({ host: "devbox-gpu", port: 22 });
    expect(endpointFor("harns-test", false)).toEqual({ host: "harns-test", port: 22 });
  });

  it("falls back to the name for machines without a forward", () => {
    const { endpointFor } = load("devbox,devbox-gpu");
    expect(endpointFor("devbox-nas", true)).toEqual({ host: "devbox-nas", port: 22 });
  });

  it("only skips the Tailscale check in debug builds", () => {
    const { assumeTailnet } = load("devbox");
    expect(assumeTailnet(true)).toBe(true);
    expect(assumeTailnet(false)).toBe(false);
  });
});
