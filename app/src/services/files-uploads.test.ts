import { parseChanges, parseDiff, resolvePath } from "./files";
import { MAX_IMAGE_BYTES, shrinkPlan, withAttachments } from "./uploads";

describe("files", () => {
  it("resolves a reply's relative path against the session's folder", () => {
    expect(resolvePath("/srv/code/trailhead", "web/main.js:12")).toBe("/srv/code/trailhead/web/main.js");
    expect(resolvePath("/srv/code/trailhead/web", "../docs/x.md")).toBe("/srv/code/trailhead/docs/x.md");
    expect(resolvePath("/srv/x", "/etc/hosts")).toBe("/etc/hosts");
  });
  it("lists changed files with their +/− counts", () => {
    const c = parseChanges("4\t2\tweb/main.js\n18\t0\tdocs/elevation.md\n", " M web/main.js\n?? docs/elevation.md\n");
    expect(c).toEqual([{ path: "web/main.js", status: "M", added: 4, removed: 2 }, { path: "docs/elevation.md", status: "??", added: 18, removed: 0 }]);
  });
  it("parses a unified diff into hunks", () => {
    const h = parseDiff("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@ f()\n-old\n+new\n same\n");
    expect(h).toHaveLength(1);
    expect(h[0].lines.map((l) => l.kind + l.text)).toEqual(["-old", "+new", " same"]);
  });
});

describe("uploads", () => {
  it("leaves small images alone, shrinks big ones to around the limit", () => {
    expect(shrinkPlan({ bytes: 100_000, width: 1000 })).toBeNull();
    const plan = shrinkPlan({ bytes: 2_000_000, width: 3000, height: 4000 })!;
    expect(plan.width).toBeLessThan(3000 * Math.sqrt(MAX_IMAGE_BYTES / 2_000_000));
  });
  it("names uploaded files the harness's way", () => {
    expect(withAttachments("claude-code", ["/tmp/hc/a.png"], "why?")).toBe("@/tmp/hc/a.png why?");
    expect(withAttachments(null, ["/tmp/hc/a.png"], "why?")).toBe("/tmp/hc/a.png why?");
  });
});

describe("Files from the S24 walkthrough", () => {
  const { parseDiff, parseListing } = require("./files");
  it("diff lines carry their old and new line numbers", () => {
    const hunks = parseDiff("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -10,3 +10,3 @@ fn\n keep\n-old\n+new\n keep2\n");
    expect(hunks[0].lines).toEqual([
      { kind: " ", text: "keep", old: 10, new: 10 },
      { kind: "-", text: "old", old: 11 },
      { kind: "+", text: "new", new: 11 },
      { kind: " ", text: "keep2", old: 12, new: 12 },
    ]);
  });
  it("a folder lists folders first, without .git", () => {
    expect(parseListing("/srv/x/", "b.md\n.git/\nsrc/\na.txt\n.github/\n")).toEqual([
      { name: ".github", path: "/srv/x/.github", dir: true },
      { name: "src", path: "/srv/x/src", dir: true },
      { name: "a.txt", path: "/srv/x/a.txt", dir: false },
      { name: "b.md", path: "/srv/x/b.md", dir: false },
    ]);
  });
});
