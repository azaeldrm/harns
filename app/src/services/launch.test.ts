import { loginLine, startIn } from "./launch";

describe("starting programs on a machine", () => {
  it("an absolute folder is hc's cwd; the program runs through the login shell", () => {
    expect(startIn("/srv/work/x", ["claude", "hi there"])).toEqual({ cwd: "/srv/work/x", line: loginLine(["claude", "hi there"]) });
  });
  it("~ and ~/sub become a cd in the line (hc doesn't expand ~)", () => {
    expect(startIn("~", ["pi"])).toEqual({ line: `exec "\${SHELL:-/bin/sh}" -lc 'cd ~ && exec '\\''pi'\\'''` });
    const sub = startIn("~/my code", ["pi"]);
    expect(sub.cwd).toBeUndefined();
    expect(sub.line).toContain("cd ~/");
    expect(sub.line).toContain("my code");
  });
});
