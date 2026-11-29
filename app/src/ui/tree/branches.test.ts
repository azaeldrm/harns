import { branchScript, parseBranches } from "./branches";

describe("branches", () => {
  it("quotes folders safely, including ones with quotes", () => {
    expect(branchScript(["/srv/code/murmur", "/tmp/it's"])).toContain(`'/tmp/it'\\''s'`);
  });
  it("parses dir<TAB>branch lines, ignoring the rest", () => {
    expect(parseBranches("/srv/code/murmur\tmain\n/srv/homelab/docker\tmaster\ngarbage\n")).toEqual({ "/srv/code/murmur": "main", "/srv/homelab/docker": "master" });
  });
});
