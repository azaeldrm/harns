import { readFileSync } from "fs";
import path from "path";
import { parsePrompt } from "@harns/core/model/chat/prompts.js";
import { HARNESSES } from "./send";
import { doneNotice, needsYouNotice, transition } from "./needs-you";
import { answer, yesNoIndex } from "./answer";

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
    const body = needsYouNotice("m1", "hc", { ...term, status: { ...term.status, msg: "Allow edit to web/main.js?" } }, prompt).body;
    expect(body.split("\n")[0]).toBe("Allow edit to web/main.js? · hc");
    expect(body).toContain("touch perm-test.txt");
  });
  it("Yes from the lock screen comes with the command it approves, below the question (agy)", () => {
    const agyScreen = readFileSync(path.join(__dirname, "../ui/chat/fixtures/agy-command.txt"), "utf8");
    const p = parsePrompt(HARNESSES.antigravity, agyScreen);
    const n = needsYouNotice("m1", "hc", { ...term, status: { state: "blocked", app: "antigravity" } }, p);
    expect(n.yes).toBe("Yes");
    expect(n.body.split("\n")).toEqual(["Run this command? · hc", "Reason: `deploy.sh` changes what the staging server runs, which cannot be automatically undone.", "Requesting permission for:", "./deploy.sh staging --now"]);
  });
  it("a command too long to read in the notification gets No and Open, not Yes", () => {
    const long = { question: ["Requesting permission for:", `./deploy.sh ${"--flag ".repeat(40)}`, "Run this command?"], options: [{ n: 1, label: "Yes, run command" }, { n: 2, label: "No, cancel" }] };
    const n = needsYouNotice("m1", "hc", { ...term, status: { state: "blocked", app: "antigravity" } }, long);
    expect([n.yes, n.no]).toEqual([null, "No"]);
    expect(n.expect).toBeTruthy();
  });
  it("Claude Code's command is in the body too", () => {
    expect(needsYouNotice("m1", "hc", term, prompt).body.split("\n").slice(1)).toContain("touch perm-test.txt");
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
  describe("a program harns has no prompt rules for (Hermes)", () => {
    const hermesScreen = readFileSync(path.join(__dirname, "../ui/chat/fixtures/hermes-approval.txt"), "utf8");
    const hermes = { address: "t1b", name: "hermes", cwd: "/home/azael", foreground: { name: "docker", cwd: "/home/azael" }, labels: {}, status: { state: "blocked", kind: "permission", app: "hermes" } };
    const p = parsePrompt(null, hermesScreen);
    it("its boxed approval menu is read: the options, the one selected, the title and command as the question", () => {
      expect(p?.options.map((o: any) => o.label)).toEqual(["Allow once", "Allow for this session", "Add to permanent allowlist", "Deny"]);
      expect(p?.options[0].selected).toBe(true);
      expect(p?.question.join(" ")).toContain("rm -rf /srv/data/old-backups");
    });
    it("its notification offers Yes (Allow once) and No (Deny)", () => {
      const n = needsYouNotice("m1", "homelab", hermes, p);
      expect([n.yes, n.no]).toEqual(["Yes", "No"]);
      expect([yesNoIndex(p, "yes"), yesNoIndex(p, "no")]).toEqual([0, 3]);
    });
    it("No presses down to Deny and Enter; Yes presses Enter on Allow once", async () => {
      const calls: any[] = [];
      const conn = { call: async (m: string, a: any) => { calls.push([m, a]); return m === "terminal.read" ? { text: hermesScreen } : {}; } };
      expect(await answer(conn, "t1b", "hermes", n0().expect!, (q) => yesNoIndex(q, "no"))).toBe("answered");
      expect(calls.at(-1)).toEqual(["terminal.keys", { terminal: "t1b", keys: ["down", "down", "down", "enter"] }]);
      await answer(conn, "t1b", "hermes", n0().expect!, (q) => yesNoIndex(q, "yes"));
      expect(calls.at(-1)).toEqual(["terminal.keys", { terminal: "t1b", keys: ["enter"] }]);
    });
    const n0 = () => needsYouNotice("m1", "homelab", hermes, p);
    it("a box with no numbered, selected list isn't a prompt", () => {
      expect(parsePrompt(null, "╭──────────╮\n│ Welcome to Hermes │\n│ 1. Read the docs │\n╰──────────╯\n")).toBeNull();
    });
    it("a harness with its own prompt rules isn't read for boxes", () => {
      expect(parsePrompt(HARNESSES["claude-code"], hermesScreen)).toBeNull();
    });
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
