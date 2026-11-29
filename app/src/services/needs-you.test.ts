import { readFileSync } from "fs";
import path from "path";
import { parsePrompt } from "@harns/core/model/chat/prompts.js";
import { HARNESSES } from "./send";
import { doneNotice, needsYouNotice, transition } from "./needs-you";
import { yesNoIndex } from "./answer";

const screen = readFileSync(path.join(__dirname, "../ui/chat/fixtures/claude-perm.txt"), "utf8");
const prompt = parsePrompt(HARNESSES["claude-code"], screen);
const term = { address: "t4", name: "claude", cwd: "/srv/code/murmur", foreground: { name: "claude", cwd: "/srv/code/murmur" }, labels: { "harns.title": "Fix the flaky test" }, status: { state: "blocked", kind: "permission", app: "claude", msg: "" } };

describe("needs-you notifications", () => {
  it("a blocked Claude Code permission prompt: title, its question as the body, Yes and No", () => {
    const n = needsYouNotice("m1", "homelab-compute", term, prompt);
    expect(n.title).toBe("Fix the flaky test needs you");
    expect(n.body).toContain("homelab-compute");
    expect(n.body.length).toBeGreaterThan("homelab-compute".length + 3);
    expect([n.yes, n.no]).toEqual(["Yes", "No"]);
    expect(n.link).toBe("harns://agent/m1/t4");
    expect(n.channel).toBe("needs-you");
    expect(n.expect).toBeTruthy();
  });
  it("the status message wins over the prompt's question", () => {
    expect(needsYouNotice("m1", "hc", { ...term, status: { ...term.status, msg: "Allow edit to web/main.js?" } }, prompt).body).toBe("Allow edit to web/main.js? · hc");
  });
  it("without a readable prompt: no buttons, just Open", () => {
    const n = needsYouNotice("m1", "hc", term, null);
    expect([n.yes, n.no]).toEqual([null, null]);
    expect(n.body).toBe("It's waiting on you. · hc");
  });
  it("Yes and No map to the prompt's options", () => {
    expect(yesNoIndex(prompt, "yes")).toBe(0);
    expect(yesNoIndex(prompt, "no")).toBe(prompt!.options.length - 1);
  });
  it("transitions: started waiting, stopped waiting, finished", () => {
    expect(transition("working", "blocked")).toBe("blocked");
    expect(transition("blocked", "blocked")).toBeNull();
    expect(transition("blocked", "working")).toBe("unblocked");
    expect(transition("working", "done")).toBe("done");
    expect(transition("idle", "idle")).toBeNull();
  });
  it("done notices say which agent finished, where", () => {
    const n = doneNotice("m1", "hc", { ...term, status: { state: "done" } });
    expect([n.title, n.body, n.channel]).toEqual(["Fix the flaky test finished", "murmur · hc", "agent-done"]);
  });
});
