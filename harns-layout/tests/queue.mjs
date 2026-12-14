import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stage } from "./stage.mjs";
const s = stage();
const element = join(s.dir, "element.js");
writeFileSync(element, readFileSync(element, "utf8").replace("k === \"then\"", `
  k === "on_action" ? (action, callback) => { globalThis.actions.set(action, callback); return el(); } : k === "then"`));
globalThis.actions = new Map();
const { MessageQueue, TURN_START } = await s.load("model/queue.js");
const { Kept, memory } = await s.load("kept.js");
const { bindComposerKeys } = await s.load("keys.js");
const { Composer } = await s.load("components/composer.js");
let failed = 0;
const check = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${what}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};
const msg = text => ({ text, attachments: [] });
const q = new MessageQueue(new Kept("queue", 50, memory()));
q.add("a", msg("first")); q.add("a", msg("second")); q.add("b", msg("other"));
check(q.list("a").map(m => m.text), ["first", "second"], "messages wait in the order written, per session");
check([q.take("a", "working", 0), q.take("a", "blocked", 0)], [null, null], "nothing is sent while the agent works or asks something");
check(q.take("a", "done", 1000)?.text, "first", "the oldest goes once the turn is done");
check(q.take("a", "done", 2000), null, "the next waits while the turn it started hasn't begun");
check(q.take("a", "working", 3000), null, "and while that turn runs");
check(q.take("a", "idle", 4000)?.text, "second", "then goes when that turn ends");
check(q.list("a"), [], "the session's queue is empty");
check(q.owners(), ["b"], "other sessions keep theirs");
q.take("b", "idle", 0);
q.add("b", msg("later"));
check(q.take("b", "idle", TURN_START + 1)?.text, "later", "an agent that never showed working doesn't hold the queue forever");
q.add("c", msg("x")); q.add("c", msg("y")); q.remove("c", 0);
check(q.list("c").map(m => m.text), ["y"], "a queued message can be removed");
q.remove("c", 0);
check(q.owners(), [], "removing the last one forgets the session");
const store = new Kept("queue", 50, memory());
new MessageQueue(store).add("d", msg("survives"));
check(new MessageQueue(store).list("d").map(m => m.text), ["survives"], "a queue on a store outlives the queue that wrote it");
check(new MessageQueue(store).take("d", "idle", 0)?.text === "survives" && store.all(), {}, "and taking the last one empties the store");

let keys;
bindComposerKeys({ bind_keys: bindings => { keys = bindings; }, timer: { every: () => {} } });
const queueKey = keys.find(k => k.keystroke === "alt-enter");
check(queueKey?.context, "HerdrChatReply > Input", "Alt+Enter takes priority only in the reply box");
const reply = { __proto__: Composer.prototype, host: { key: "a" }, input: { value: () => "draft reply" }, attachments: [],
  menu: { render: () => null }, queuedStrip: () => null, blank: () => false,
  takeBox: () => msg("draft reply"), queue: Composer.prototype.queue, queued: q };
Composer.prototype.render.call(reply, {}, null);
let consumed = false;
globalThis.actions.get(queueKey?.action)?.({}, { stop_propagation: () => { consumed = true; }, notify: () => {} });
check([consumed, q.list("a").map(m => m.text)], [true, ["draft reply"]],
  "the focused action consumes Alt+Enter and queues the draft for the working agent");
s.cleanup();
process.exit(failed ? 1 : 0);
