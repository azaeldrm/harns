import { stage } from "./stage.mjs";

const { skillToken, matchSkills, withSkill, parseSkills, menuItems, menuFor, menuTriggers, withItem, menuArgs, parseWhere, typedInFull, picksSession } = await stage().load("model/skills.js");
const { HARNESSES } = await stage().load("harnesses/index.js");
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};
const S = (name, description = "") => ({ name, description, source: "" });

check("a slash opening the message starts one", skillToken("/om", ["/"]), { start: 0, trigger: "/", query: "om" });
check("alone too", skillToken("/", ["/"]), { start: 0, trigger: "/", query: "" });
check("a slash mid-message doesn't: it's a path", skillToken("look at /etc", ["/"]), null);
check("$ starts any word where the harness takes it", skillToken("first $im", ["$", "/"]), { start: 6, trigger: "$", query: "im" });
check("a harness without that trigger ignores it", skillToken("$im", ["/"]), null);
check("a finished word closes it", skillToken("/omarchy ", ["/"]), null);
check("nor does plain text open it", skillToken("hello", ["/", "$", "@"]), null);
check("no harness info, no menu", skillToken("/om", undefined), null);

const list = [S("zeta", "about omarchy things"), S("omarchy-app"), S("my-omarchy"), S("omarchy"), S("other")];
check("name starts first, then names containing it, then descriptions", matchSkills(list, "om").map(s => s.name), ["omarchy", "omarchy-app", "my-omarchy", "zeta"]);
check("any case", matchSkills(list, "OMARCHY-A").map(s => s.name), ["omarchy-app"]);
check("empty query lists everything, alphabetical", matchSkills(list, "").map(s => s.name), ["my-omarchy", "omarchy", "omarchy-app", "other", "zeta"]);
const owned = (name, source) => ({ ...S(name), source });
check("a project's come first, then the person's own, then what came with the harness, however they sort by name",
  matchSkills([owned("anthropic:docs", "built-in"), owned("explore-effort", "personal"), owned("zzz-here", "project"), owned("anthropic:pdf", "built-in"), owned("implement-tasks", "personal")], "").map(s => s.name),
  ["zzz-here", "explore-effort", "implement-tasks", "anthropic:docs", "anthropic:pdf"]);
check("a better match still beats ownership", matchSkills([owned("my-docs-tool", "personal"), owned("docs", "built-in")], "docs").map(s => s.name), ["docs", "my-docs-tool"]);
check("no match is empty, so the menu stays out of the way", matchSkills(list, "compact"), []);
check("typing Pi's own /skill: form still filters", matchSkills(list, "skill:omarchy-", "/skill:").map(s => s.name), ["omarchy-app"]);

for (const [id, want] of [["claude-code", "/omarchy "], ["codex", "$omarchy "], ["pi", "/skill:omarchy "], ["opencode", "@omarchy "]]) {
  const { triggers, invoke } = HARNESSES[id].skills;
  check(`${id} inserts its own form`, withSkill(`${invoke[0]}om`, skillToken(`${invoke[0]}om`, triggers), invoke, "omarchy"), want);
}
check("Codex's / still inserts $, which is what runs a skill", withSkill("/om", skillToken("/om", HARNESSES.codex.skills.triggers), "$", "omarchy"), "$omarchy ");
check("OpenCode's / still inserts @", withSkill("/om", skillToken("/om", HARNESSES.opencode.skills.triggers), "@", "omarchy"), "@omarchy ");
check("words before it stay", withSkill("first $im", { start: 6 }, "$", "imagegen"), "first $imagegen ");

const enc = encodeURIComponent;
check("the reader's lines become skills, odd characters intact",
  parseSkills(`NOTE|x\nS|${enc("a:b")}|${enc("does 50% | more")}|project\nS|c||\n`), [{ name: "a:b", description: "does 50% | more", source: "project", kind: "skill" }, { name: "c", description: "", source: "", kind: "skill" }]);
check("C lines are commands", parseSkills(`C|ship|Ship%20it|personal\n`), [{ name: "ship", description: "Ship it", source: "personal", kind: "command" }]);

const read = [{ name: "omarchy", description: "bar", source: "personal", kind: "skill" }, { name: "ship", description: "Ship it", source: "project", kind: "command" },
  { name: "compact", description: "My own compact", source: "personal", kind: "command" }];
for (const id of Object.keys(HARNESSES)) {
  const h = HARNESSES[id], items = menuItems(h, read);
  check(`${id}: / opens its menu`, menuTriggers(h).includes("/"), true);
  check(`${id}: its own commands are offered`, items.filter(i => i.source === "built-in" && i.kind === "command").length > 10, true);
  check(`${id}: one text is offered once, the person's own winning`, items.filter(i => i.text === "/compact").map(i => i.description), ["My own compact"]);
  check(`${id}: an added command is offered as /name`, menuFor(h, items, "/shi")?.items.map(i => i.text), ["/ship"]);
}
const cc = HARNESSES["claude-code"], ccItems = menuItems(cc, read);
check("Claude Code: / lists commands and skills together", ["/omarchy", "/ship", "/model"].every(t => menuFor(cc, ccItems, "/").items.some(i => i.text === t)), true);
check("a command and a skill match the same way", menuFor(cc, ccItems, "/mod").items[0].text, "/model");
check("commands open only at the message's start", menuFor(cc, ccItems, "see /mod"), null);
const cx = HARNESSES.codex, cxItems = menuItems(cx, read);
check("Codex: $ lists only skills", menuFor(cx, cxItems, "$").items.map(i => i.text), ["$omarchy"]);
check("Codex: / lists its commands and skills too", ["/review", "$omarchy"].every(t => menuFor(cx, cxItems, "/").items.some(i => i.text === t)), true);
check("Codex: a prompt typed in full still matches", menuFor(cx, menuItems(cx, [{ name: "prompts:fix", description: "", source: "personal", kind: "command" }]), "/prompts:f").items.map(i => i.text), ["/prompts:fix"]);
const pi = HARNESSES.pi, piItems = menuItems(pi, read);
check("Pi: a skill is offered in its /skill: form", menuFor(pi, piItems, "/omar").items.map(i => i.text), ["/skill:omarchy"]);
check("Pi: its own form typed in full", menuFor(pi, piItems, "/skill:om").items[0].text, "/skill:omarchy");
check("OpenCode: @ lists skills, not commands", menuFor(HARNESSES.opencode, menuItems(HARNESSES.opencode, read), "@").items.map(i => i.text), ["@omarchy"]);
check("choosing one puts its text in the box", withItem("/mo", { start: 0 }, { text: "/model" }), "/model ");
check("no reader yet: built-ins still show", menuFor(cc, menuItems(cc), "/comp").items[0].text, "/compact");
const args = menuArgs(cx);
check("the reader is asked for skills and added commands, not the built-in list", [args[0], args[2], JSON.parse(args[3]).builtin], ["--skills", "--commands", undefined]);
check("Codex's prompts come with their prefix", JSON.parse(args[3]).prefix, "prompts:");

const hermes = HARNESSES.hermes, where = parseWhere("C|x|y|personal\nW|container\n");
const commandsOf = items => items.map(i => i.name);
check("the reader says where the harness runs", where, ["container"]);
check("a Hermes in a container offers no voice, wake, paste or update",
  ["voice", "wake", "paste", "update"].filter(n => commandsOf(menuItems(hermes, [], where)).includes(n)), []);
check("its other commands stay", ["copy", "browser", "new"].every(n => commandsOf(menuItems(hermes, [], where)).includes(n)), true);
check("a Hermes of this machine's own offers them all", ["voice", "wake", "paste", "update"].every(n => commandsOf(menuItems(hermes, [])).includes(n)), true);
check("the reader isn't asked about them", JSON.parse(menuArgs(hermes)[3]).notIn, undefined);

check("Enter sends a command typed in full, and inserts any other", ["/resume", "/resume ", "/res", "$omarchy"].map(x => typedInFull(x, { text: x[0] === "$" ? "$omarchy" : "/resume" })), [true, true, false, false]);
check("picking a past session is told from resuming a named one", ["/resume", "/sessions ", "/resume fix-chat", "/model"].map(picksSession), [true, true, false, false]);

process.exit(failed ? 1 : 0);
