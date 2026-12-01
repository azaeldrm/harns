import { branchScript, parseBranches } from "./branches";

describe("branches", () => {
  it("quotes folders safely, including ones with quotes", () => {
    expect(branchScript(["/srv/work/ripple", "/tmp/it's"])).toContain(`'/tmp/it'\\''s'`);
  });
  it("parses dir<TAB>branch lines, ignoring the rest", () => {
    expect(parseBranches("/srv/work/ripple\tmain\n/srv/hilltop/docker\tmaster\ngarbage\n")).toEqual({ "/srv/work/ripple": "main", "/srv/hilltop/docker": "master" });
  });
});

describe("context bars (core's freshContext, as the desktop)", () => {
  const { parseContext } = require("./context");
  it("leaves out a snapshot older than its terminal: a reused address doesn't show the last program's context", () => {
    const out = [JSON.stringify({ address: "t1", percent: 40, updatedAt: 200 }), JSON.stringify({ address: "t2", percent: 90, updatedAt: 100 })].join("\n");
    const terminals = [{ address: "t1", state: "live", created_ms: 150_000 }, { address: "t2", state: "live", created_ms: 150_000 }];
    expect(parseContext(out, terminals)).toEqual({ t1: 40 });
  });
});

describe("context bars before the terminal list arrives", () => {
  const { parseContext } = require("./context");
  it("counts every reading until the terminals are known (no empty bars on launch)", () => {
    const out = JSON.stringify({ address: "t1", percent: 40, updatedAt: 200 });
    expect(parseContext(out, [])).toEqual({ t1: 40 });
    expect(parseContext(out)).toEqual({ t1: 40 });
  });
});
