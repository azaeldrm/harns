import { branchScript, parseBranches } from "./branches";

describe("branches", () => {
  it("quotes folders safely, including ones with quotes", () => {
    expect(branchScript(["/srv/work/ripple", "/tmp/it's"])).toContain(`'/tmp/it'\\''s'`);
  });
  it("parses dir<TAB>branch lines, ignoring the rest", () => {
    expect(parseBranches("/srv/work/ripple\tmain\n/srv/hilltop/docker\tmaster\ngarbage\n")).toEqual({ "/srv/work/ripple": "main", "/srv/hilltop/docker": "master" });
  });
});
