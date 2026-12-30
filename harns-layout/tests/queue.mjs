import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { stage } from "./stage.mjs";
const s = stage();
const element = join(s.dir, "element.js");
writeFileSync(element, `export const el = (id = null) => new Proxy(function () {}, {
  get: (_t, k) => k === "then" ? undefined
    : k === "id" ? nextId => el(nextId)
    : k === "when" ? (c, f) => (c ? f(el(id)) : el(id))
    : k === "on_action" ? (action, callback) => { globalThis.actions.set(action, callback); return el(id); }
    : k === "on_click" ? callback => { if (id) globalThis.clicks.set(id, callback); return el(id); }
    : () => el(id),
  apply: () => el(id),
});`);
globalThis.actions = new Map();
globalThis.clicks = new Map();
const { MessageQueue, TURN_START } = await s.load("model/queue.js");
const { Kept, memory } = await s.load("kept.js");
const { bindComposerKeys } = await s.load("keys.js");
const { Composer } = await s.load("components/composer.js");
const { chatKey } = await s.load("common.js");
const { target } = await s.load("terminal.js");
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
q.add("e", msg("one")); q.add("e", msg("two"));
check(q.takeAt("e", 1, 1000)?.text, "two", "takeAt takes the chosen queued message immediately");
check(q.list("e").map(m => m.text), ["one"], "takeAt leaves the other queued messages in place");
check(q.take("e", "idle", 2000), null, "takeAt paces the next automatic drain until the turn begins");
check(q.takeAt("e", 5, 2000), null, "takeAt returns null when the index is out of range");
q.remove("e", 0);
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

const active = target();
const activeKey = chatKey(active);
const q2 = new MessageQueue(new Kept("queue-send-now", 50, memory()));
q2.add(activeKey, msg("send me now"));
q2.add(activeKey, msg("wait for later"));
const delivered = [];
const stripHost = {
  __proto__: Composer.prototype,
  host: { key: activeKey, sending: false, backdropShown: false },
  queued: q2,
  sendQueued: Composer.prototype.sendQueued,
  deliver: (_t, owner, text) => { delivered.push([owner, text]); },
};
Composer.prototype.queuedStrip.call(stripHost, { border: "#333", surface: "#111111", dim: "#666", muted: "#aaa", raised: "#222" }, active);
globalThis.clicks.get("queued-send-0")?.({}, { notify: () => {} });
check([delivered, q2.list(activeKey).map(m => m.text)], [[[activeKey, "send me now"]], ["wait for later"]],
  "clicking Send now on a queued message delivers it immediately and keeps the rest queued");
s.cleanup();
process.exit(failed ? 1 : 0);
