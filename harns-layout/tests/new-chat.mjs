import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { stage } from "./stage.mjs";

/** The new session's box (Home) on a herdr played here: `world` holds what it has open, runs and answers. */
const world = globalThis.world = { store: {}, ran: [], placed: [], opens: true, uploads: true };
const s = stage();
const herdr = join(s.dir, "node_modules", "herdr", "index.js");
writeFileSync(herdr, readFileSync(herdr, "utf8")
  .replace("shared = () => null, setShared = () => {}", "shared = k => world.store[k] ?? null, setShared = (k, v) => { world.store[k] = v; }")
  .replace("run = () => {}, ", "")
  .replace(/export const exec = .*/, `export const exec = async (cmd, args) => {
    if (!args.some(a => String(a).endsWith("place-image.py"))) return { code: cmd === "uname" ? 0 : 1, stdout: cmd === "uname" ? "Linux" : "", stderr: "" };
    const [file, machine] = args.slice(-3);
    world.placed.push([file, machine]);
    return world.uploads && !(world.failsOn === file) ? { code: 0, stdout: "/state/harns/files/new-chat/" + file.split("/").pop() + "\\n", stderr: "" } : { code: 1, stdout: "", stderr: "box isn't connected" };
  };`)
  .replace("panes = () => []", "panes = () => world.panes ?? []")
  + `
export const spaces = () => world.spaces, machines = () => world.machines, openOverlay = () => {}, closeOverlay = () => {}, pickFolder = async () => null;
export const knownAgents = async ({ on } = {}) => (world.knownByMachine?.[on ?? ""] ?? [["claude", "Claude Code"], ["codex", "Codex"], ["opencode", "OpenCode"], ["agy", "Antigravity"]])
  .map(([key, name]) => ({ key, name, run: [key], installed: true }));
export const run = (command, args) => {
  world.ran.push([command, args]);
  if (world.opens) world.spaces = world.spaces.map(sp => sp.id === args.space ? { ...sp, tabs: [...sp.tabs, { id: "new" + world.ran.length }] } : sp);
};`);
const base = join(s.dir, "node_modules", "gpui-base", "index.js");
writeFileSync(base, readFileSync(base, "utf8").replace(/export const TextareaState = .*/, `export const TextareaState = { new: () => {
  let text = ""; const on = {};
  return { value: () => text, set_value: v => { text = v; }, on: (e, f) => { on[e] = f; }, type: (v, cx) => { text = v; on.change({}, cx); }, press: cx => on.submit({}, cx),
    set_soft_wrap() {}, set_auto_grow() {}, set_selected_range() {}, selected_range: () => ({ start: 0, end: 0 }), focus() {} };
} };
export const Popover = { new: () => el() };`));

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

/** A view's context: tasks run at once and waits take no time, the clock moving on by what they asked for. */
let clock = 1790000000000, tasks = [];
Date.now = () => clock;
const cx = { notify() {}, bind_keys() {}, stop_propagation() {}, timer: { every() {}, after: (_ms, f) => tasks.push(Promise.resolve().then(() => f(cx))) },
  spawn: f => tasks.push(f(cx)), sleep: async ms => { clock += ms; } };
const settle = async () => { while (tasks.length) await Promise.all(tasks.splice(0)); };

const { Home } = await s.load("home.js");
const { LAST_AGENT } = await s.load("home-plan.js");
const { keptImages, savedDraft } = await s.load("draft.js");
const pic = name => ({ name, file: `/h/cache/agent-chat/${name}`, rel: `cache/agent-chat/${name}` });
const draft = () => savedDraft("new-chat");
let started = 0;
const open = async (agent, machine = null) => {
  Object.assign(world, { ran: [], placed: [], opens: true, uploads: true, failsOn: null, machines: [{ name: null }, { name: "box" }],
    spaces: [{ id: "s1", machine: null, folder: "/work", active: machine === null, tabs: [{ id: "t" }] }, { id: "s2", machine: "box", folder: "/srv", active: machine === "box", tabs: [{ id: "box/t" }] }] });
  started = 0;
  const home = new Home(cx, { form: "space", onStart: () => { started++; }, onEscape: () => { started = -1; } });
  await settle();
  home.agent = agent;
  return home;
};

let home = await open("Claude Code");
home.input.type("what is this?", cx);
home.attach(pic("a.png").file, "a.png", cx);
await settle();
check("what's written is kept as a draft, images too", draft(), { text: "what is this?", attachments: [pic("a.png")] });
home = await open("Claude Code");
check("and is there when the box opens again", [home.input.value(), home.attachments], ["what is this?", [pic("a.png")]]);
home.input.press(cx);
await settle();
check("Enter puts the image on this computer, then starts the agent with both", [world.placed, world.ran],
  [[[pic("a.png").file, ""]], [["tab.new", { space: "s1", folder: "/work", argv: ["claude"], task: "@/state/harns/files/new-chat/a.png what is this?" }]]]);
check("once the tab is open the box is empty and closes", [home.input.value(), home.attachments, draft(), started], ["", [], null, 1]);
home.lineKey(-1, cx);
check("↑ in the empty box brings the last message back", [home.input.value(), home.attachments], ["what is this?", [pic("a.png")]]);
check("whose image cache pruning leaves alone", keptImages().includes(pic("a.png").file), true);

home = await open("Codex", "box");
home.input.type("compare", cx);
home.attachments = [pic("a.png"), pic("b.png")];
world.failsOn = pic("b.png").file;
home.send(cx);
await settle();
check("a failed upload starts nothing and keeps everything", [world.ran, home.input.value(), home.attachments.length, started, home.note],
  [[], "compare", 2, 0, "Couldn't send b.png to box: box isn't connected"]);
world.failsOn = null;
home.send(cx);
await settle();
check("trying again sends only what hadn't arrived", world.placed.map(([file]) => file.split("/").pop()), ["a.png", "b.png", "b.png"]);
check("to a machine's own folder, in a tab there", world.ran, [["tab.new", { space: "s2", folder: "/srv",
  argv: ["codex", "--image=/state/harns/files/new-chat/a.png", "--image=/state/harns/files/new-chat/b.png"], task: "compare" }]]);

home = await open("OpenCode");
world.opens = false;
home.input.type("fix it", cx);
home.send(cx);
home.send(cx);
await settle();
check("a tab that never opens gives the message back, sent once", [world.ran.length, home.input.value(), draft()?.text, started, /still here/.test(home.note)], [1, "fix it", "fix it", 0, true]);
world.opens = true;
home.send(cx);
home.input.type("fix it, and the tests", cx);
await settle();
check("what's typed while it starts stays", [started, home.input.value()], [1, "fix it, and the tests"]);

home = await open("Terminal");
home.input.type("later", cx);
home.dropFiles(["/x/a.png"], cx);
home.send(cx);
await settle();
check("a plain terminal starts without the message, which stays, and takes no images", [world.ran[0][1].argv, home.input.value(), home.attachments, started], [undefined, "later", [], 1]);

home = await open("Claude Code");
const other = await open("Claude Code");
other.input.type("from the dialog", cx);
await settle();
home.followDraft(cx);
await settle();
check("Home's screen follows the draft the dialog changed", home.input.value(), "from the dialog");
home.input.type("/hel", cx);
home.enter(cx);
check("Enter with the menu open picks the command instead of sending", [home.input.value(), world.ran], ["/help ", []]);
home.escape(cx);
check("Esc leaves the dialog", started, -1);
home.render(cx);

world.store = {};
world.knownByMachine = null;
home = await open("Antigravity");
home.input.type("check logs", cx);
home.send(cx);
await settle();
check("starting a chat remembers that agent as LAST_AGENT", world.store[LAST_AGENT], { key: "agy", name: "Antigravity" });
const nextDialog = new Home(cx, { form: "space", onStart: () => {}, onEscape: () => {} });
await settle();
check("a new chat window defaults to the latest used agent instead of the first listed", nextDialog.agent, "Antigravity");

const fullHome = new Home(cx, { form: "full", onStart: () => {}, onEscape: () => {} });
await settle();
check("Home screen defaults to the latest used agent too", fullHome.agent, "Antigravity");
world.knownByMachine = {
  "": [["claude", "Claude Code"], ["agy", "Antigravity"]],
  box: [["claude", "Claude Code"], ["codex", "Codex"]],
};
fullHome.reset(cx, "box", null, { keepAgent: true });
await settle();
check("switching to a machine without the latest used agent falls back to its first installed agent", fullHome.agent, "Claude Code");
fullHome.reset(cx, null, null, { keepAgent: true });
await settle();
check("switching back to a machine that has the latest used agent picks it again", fullHome.agent, "Antigravity");

world.knownByMachine = null;
world.store[LAST_AGENT] = { key: "codex", name: "Codex" };
fullHome.reset(cx, null, null);
await settle();
check("navigating to Home again picks up an updated LAST_AGENT", fullHome.agent, "Codex");

const termHome = await open("Terminal");
termHome.send(cx);
await settle();
check("starting a plain Terminal leaves LAST_AGENT unchanged", world.store[LAST_AGENT], { key: "codex", name: "Codex" });

s.cleanup();
process.exit(failed ? 1 : 0);
