import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { stage, MOD } from "./stage.mjs";
const s = stage();
const { HARNESSES, harnessFor, harnessToStart, beforeStart, supportedNames, draftPastes, textOfBox, readBack, viaDaemon } = await s.load("harnesses/index.js");
const { firstMessage } = await s.load("harnesses/routing.js");
const { menuItems, menuArgs } = await s.load("model/skills.js");
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const SHAPE = {
  id: v => typeof v === "string" && v.length > 0,
  label: v => typeof v === "string" && v.length > 0,
  images: v => ["mention", "paste", "path"].includes(v),
  mirror: v => typeof v === "boolean",
  prompt: v => v && typeof v === "object" && Object.keys(v).every(k => ["columns", "notes", "byNumber", "boxed", "working"].includes(k)),
  box: (v, h) => v === null ? h.mirror === false : Boolean(v && (v.style === "rules" || (v.style === "mark" && typeof v.mark === "string" && v.mark.length > 0))),
  skills: v => Boolean(v && Array.isArray(v.triggers) && v.triggers.length && typeof v.invoke === "string" && v.triggers.includes(v.invoke[0]) && Array.isArray(v.user) && Array.isArray(v.project) && Array.isArray(v.skip) && Object.keys(v).every(k => ["triggers", "invoke", "user", "project", "skip", "enterTwice"].includes(k))),
  commands: v => Boolean(v && Array.isArray(v.builtin) && v.builtin.length && v.builtin.every(c => Array.isArray(c) && /^[a-z][\w-]*$/.test(c[0]) && typeof c[1] === "string" && c[1])
    && new Set(v.builtin.map(c => c[0])).size === v.builtin.length && Array.isArray(v.user) && Array.isArray(v.project)
    && Object.keys(v).every(k => ["builtin", "user", "project", "nest", "prefix", "extensions", "config", "notIn"].includes(k))
    && Object.values(v.notIn ?? {}).every(names => Array.isArray(names) && names.every(n => v.builtin.some(c => c[0] === n)))),
  reader: v => typeof v === "string" && v.length > 0,
  title: v => Boolean(v && Array.isArray(v.names) && v.names.length && v.names.every(n => typeof n === "string" && n)
    && (v.tail === undefined || (typeof v.tail === "string" && v.tail.trim().length > 0))
    && Object.keys(v).every(k => ["names", "tail"].includes(k))),
  modes: v => v === undefined || Boolean(v && typeof v === "object" && Object.values(v).every(n => typeof n === "string" && n)),
  models: v => v === undefined || (Array.isArray(v) && v.every(m => m && typeof m.id === "string" && typeof m.name === "string")),
  efforts: v => v === undefined || (Array.isArray(v) && v.every(e => typeof e === "string" && e)),
  switching: v => v === undefined || Boolean(v && typeof v === "object" && ["model", "effort"].every(k => v[k] === undefined || typeof v[k] === "string")
    && (v.nextMode === undefined || (Array.isArray(v.nextMode) && v.nextMode.length > 0))),
  daemon: v => v === undefined || Boolean(v && ["thread", "choices", "reply"].every(k => typeof v[k] === "function")),
  folder: v => v === undefined || v === false,
  recordsSessions: v => v === undefined || v === true,
  first: v => v === undefined || Boolean(v && typeof v === "object" && Object.keys(v).every(k => ["image", "message", "builtin", "commands"].includes(k))
    && ["image", "message"].every(k => v[k] === undefined || /^--[a-z-]+$/.test(v[k]))),
  compact: v => v === undefined || Boolean(v && typeof v === "object" && typeof v.command === "string" && v.command.startsWith("/")
    && Object.keys(v).every(k => ["command", "exclude"].includes(k))
    && (v.exclude === undefined || (Array.isArray(v.exclude) && v.exclude.every(e => typeof e === "string")))),
  activity: v => v === undefined || v === "log",
  thoughts: v => v === undefined || v === "summary",
  look: v => Boolean(v && typeof v === "object" && ["accent", "bubble", "selected", "done"].every(k => /^#[0-9a-f]{6}$/i.test(v[k]))
    && Object.keys(v).every(k => ["accent", "bubble", "selected", "done"].includes(k))),
};
for (const [app, h] of Object.entries(HARNESSES)) {
  check(`${app}: registered under its own id`, h.id, app);
  for (const [field, valid] of Object.entries(SHAPE)) check(`${app}: has a valid ${field}`, Boolean(valid(h[field], h)), true);
  check(`${app}: has no fields beyond the adapter shape`, Object.keys(h).filter(k => !(k in SHAPE)), []);
}
check("an unsupported app has no adapter", harnessFor("nope"), null);
check("the supported names read as one phrase", supportedNames(), "Claude Code, Codex, Pi, OpenCode, Hermes, Antigravity or Perplexity");

const paste = { images: "paste" }, mention = { images: "mention" }, path = { images: "path" };
check("a pasting harness gets the paths pasted ahead of the text", draftPastes(paste, ["/a.png"], "hi"), { pastes: ["/a.png", "hi"], pasted: "hi" });
check("a mentioning harness gets @paths", draftPastes(mention, ["/a b.png"], "hi").pasted, '@"/a b.png" hi');
check("pasted image placeholders are left out of the box's text", textOfBox(paste, "[Image #1] hi"), "hi");
const img = { file: "/a.png" }, mirror = { images: [img], paths: ["/a.png"], textBox: "", pasted: "" };
check("a path harness keeps the image whose path is still in its box", readBack(path, "/a.png hi", mirror), { text: "hi", kept: [img], foreign: false });

const cx = HARNESSES.codex;
check("a message to an idle or working Codex goes through its daemon", [viaDaemon(cx, "idle", "fix the bug"), viaDaemon(cx, "working", "also this")], [true, true]);
check("an answer to a waiting prompt is typed", viaDaemon(cx, "blocked", "no, use tabs"), false);
check("a command or shell line is typed", [viaDaemon(cx, "idle", "/model"), viaDaemon(cx, "idle", "!ls")], [false, false]);
check("a message naming a skill is typed, so the terminal attaches it", [viaDaemon(cx, "idle", "use $review on this"), viaDaemon(cx, "idle", "costs $ 5")], [false, true]);
check("an agent without a daemon types every message", viaDaemon(HARNESSES["claude-code"], "idle", "hello"), false);

const starts = (key, text, paths) => firstMessage(harnessToStart(key), [key], text, paths);
check("Claude Code's first message names its images with @", starts("claude", "fix it", ["/f/a.png", "/f/b c.png"]), { run: ["claude"], task: '@/f/a.png @"/f/b c.png" fix it' });
check("Codex gets its images in its own option, so the text goes alone", starts("codex", "fix it", ["/f/a.png", "/f/b.png"]), { run: ["codex", "--image=/f/a.png", "--image=/f/b.png"], task: "fix it" });
check("and only images start it without a message", starts("codex", "", ["/f/a.png"]), { run: ["codex", "--image=/f/a.png"], task: "" });
check("Pi gets the images' paths", starts("pi", "fix it", ["/f/a.png"]), { run: ["pi"], task: "/f/a.png fix it" });
check("OpenCode, which reads a plain argument as a folder, gets its message in an option", starts("opencode", "fix a=b", ["/f/a.png"]), { run: ["opencode", "--prompt=/f/a.png fix a=b"], task: "" });
check("so does Antigravity", starts("antigravity", "fix it", []), { run: ["antigravity", "--prompt-interactive=fix it"], task: "" });
check("an agent without an adapter gets the paths", starts("goose", "fix it", ["/f/a.png"]), { run: ["goose"], task: "/f/a.png fix it" });
check("nothing typed starts an agent plainly", [starts("claude", "", []), starts("opencode", "", [])], [{ run: ["claude"], task: "" }, { run: ["opencode"], task: "" }]);
const offered = key => {
  const h = beforeStart(harnessToStart(key)), reads = menuArgs(h);
  return menuItems(h, [{ name: "tidy", description: "", kind: "skill" }, ...(reads.includes("--commands") ? [{ name: "ours", description: "", kind: "command" }] : [])]);
};
check("Claude Code's menu has its own commands before it starts", offered("claude").length > 10, true);
check("Codex's has only skills: a command would be sent as text", offered("codex").map(i => i.text), ["$tidy"]);
check("another's has skills and the commands added to it", offered("pi").map(i => i.text), ["/ours", "/skill:tidy"]);

const ids = Object.keys(HARNESSES);
const literal = new RegExp(`["'](${ids.map(i => i.replace(/[-]/g, "\\-")).join("|")})["']`);
const ALLOWED = [/^harnesses\//, /^readers\/(?!common\.py$|main\.py$)/, /^vendor\//];
/** Every file under dir, as paths relative to the mod. */
function files(dir) {
  return readdirSync(dir).flatMap(f => statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]);
}
for (const file of files(MOD).filter(f => /\.(js|py|ps1|sh)$/.test(f))) {
  const rel = relative(MOD, file).split(sep).join("/");
  if (ALLOWED.some(r => r.test(rel))) continue;
  const hit = readFileSync(file, "utf8").split("\n").find(l => literal.test(l));
  check(`${rel} names no harness (harness behavior belongs in harnesses/)`, hit ?? null, null);
}

const readers = readdirSync(join(MOD, "readers")).filter(f => f.endsWith(".py")).map(f => readFileSync(join(MOD, "readers", f), "utf8")).join("\n");
const order = JSON.parse(readFileSync(join(MOD, "readers", "manifest.json"), "utf8"));
for (const h of Object.values(HARNESSES)) check(`${h.id}: its reader "${h.reader}" is registered in readers/`, readers.includes(`READERS["${h.reader}"] = `), true);
check("every reader file is in the manifest", readdirSync(join(MOD, "readers")).filter(f => f.endsWith(".py")).sort(), [...order].sort());
check("the manifest starts with common.py and ends with main.py", [order[0], order.at(-1)], ["common.py", "main.py"]);

process.exit(failed ? 1 : 0);
