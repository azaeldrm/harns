/** A long conversation is prepared in slices and drawn a few rows at a time: herdr stops a render after 50 ms. */
import { stage } from "./stage.mjs";

const s = stage();
const { blankSession, parseReader } = await s.load("model/session.js");
const { keyRows, digestRows } = await s.load("model/transcript.js");
const { chatRows, preparedRead } = await s.load("chat-rows.js");
const { ChatList } = await s.load("components/chat-list.js");
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; };
const enc = encodeURIComponent;

const lines = ["PATH|" + enc("/log.jsonl"), "OFFSET|9", "RESET"];
for (let i = 0; i < 250; i++) lines.push(
  `M|user||${enc(`question ${i} ${"why ".repeat(200)}`)}`,
  `C|c${i}|${enc(JSON.stringify({ k: "shell", d: `run ${i}` }))}`,
  `O|c${i}|${enc(`output ${i}`)}`,
  `M|assistant|final|${enc(`answer ${i}\n\n\`\`\`js\ncode(${i})\n\`\`\`\n\nsee [a](/x/f${i}.md)`)}`);
const update = () => parseReader(lines.join("\n"));

const session = blankSession();
let pauses = 0, shownEarly = false;
const read = await preparedRead(session, update(), false, async () => { pauses++; shownEarly ||= session.messages.length > 0 || session.offset !== 0; }, -1);
check("a long read is prepared in slices", pauses > 500);
check("and nothing of it is on the session until it's ready", !shownEarly && session.messages.length === 0);
read.commit();
check("then all of it is", read.changed && session.offset === 9 && session.messages.length === 750);

const prepared = session.rows.rows;
check("the view draws the prepared rows", chatRows(session, session.messages, false) === prepared);
const keys = rows => keyRows(rows).map(r => r.key).join();
const plain = blankSession();
(await preparedRead(plain, update(), false, async () => {})).commit();
check("keys are the same with and without kept digests", keys(keyRows(prepared, session.digests)) === keys(chatRows({}, plain.messages, false).map(r => ({ ...r }))));

const missed = [];
const watched = { get: t => session.digests.get(t), set: t => missed.push(t) };
keyRows(chatRows(session, session.messages, true).map(r => ({ ...r })), watched);
check("rows made again (the agent starts working) find their digests kept", missed.length === 0);
const few = await digestRows(prepared.slice(0, 3).map(r => ({ ...r })), session.digests, async () => {});
check("digests no row uses any more are let go", few.size > 0 && few.size < 10);

const same = session.messages;
const quiet = await preparedRead(session, parseReader("PATH|" + enc("/log.jsonl") + "\nOFFSET|9"), false, async () => { throw new Error("paused"); }, -1);
quiet.commit();
check("a read with nothing new prepares nothing", !quiet.changed && session.messages === same);

globalThis.window = { rem_size: () => 16 };
const list = new ChatList();
let scrolledToBottom = 0;
list.scroll = { scroll_to_bottom() { scrolledToBottom++; } };
const rows = keyRows(prepared, session.digests);
let drawn = [], measureFlags = [], timers = 0;
const fakeCx = { notify() {}, timer: { after() { timers++; } } };
const draw = (extra = {}) => {
  drawn = []; measureFlags = [];
  list.render(fakeCx, { rows, empty: false, t: {}, inner: 700, zoom: 1, heightKey: m => m.key, waitsFor: () => false, row: (m, measuring) => { drawn.push(m); measureFlags.push(measuring); return null; }, onItemClick() {}, canJump: true, ...extra });
  for (const m of drawn) if (!(m.key in list.heights)) list.recordHeight(m.key, m.key, 50, Date.now());
  return drawn.length;
};
let most = 0;
for (let i = 0; i < 30; i++) most = Math.max(most, draw());
check("the newest rows are measured first", rows.slice(-12).every(m => m.key in list.heights));
check("however long the chat, one render measures a few rows", most <= 48);
check("every row drawn in the off-screen measurer receives measuring=true", measureFlags.every(Boolean));
check("far off-screen rows are not measured while at the bottom", !(rows[0].key in list.heights) && !(rows[100].key in list.heights) && Object.keys(list.heights).length < 60);

const bottomBefore = scrolledToBottom;
timers = 0;
list.reset();
draw();
check("a warm switch with measured bottom rows reveals on frame 1 with no reveal timer", !list.settling && scrolledToBottom === bottomBefore + 1 && timers === 0);

timers = 0;
const t0 = Date.now();
for (let i = 0; i < 12; i++) list.scheduleSettle(fakeCx, t0 + i);
check("per-row settle timers coalesce into a single delayed redraw", timers === 1);

list.visibleStart = 0; list.visibleEnd = 5;
draw();
check("rows on screen are measured when scrolled up", rows.slice(0, 5).every(m => m.key in list.heights));
for (const k of Object.keys(list.changedAt)) list.changedAt[k] -= 10000;
draw();
check("settled rows make room for remaining overscan rows without walking full history", !(rows[200].key in list.heights));

const preparedDiagrams = [];
const withDiagrams = [...rows.slice(0, 5), { kind: "diagram", key: "d-off", text: "flowchart LR\n  A --> B" }, ...rows.slice(5), { kind: "diagram", key: "d-near", text: "flowchart LR\n  C --> D" }];
const diagList = new ChatList();
diagList.scroll = { scroll_to_bottom() {} };
diagList.render(fakeCx, {
  rows: withDiagrams, empty: false, t: {}, inner: 700, zoom: 1,
  heightKey: m => m.key, waitsFor: () => false,
  prepare: m => { if (m.kind === "diagram") preparedDiagrams.push(m.key); },
  row: () => null, onItemClick() {}, canJump: true,
});
check("diagram preparation runs only on active-window rows, never off-screen history", preparedDiagrams.length === 1 && preparedDiagrams[0] === "d-near");

const lruList = new ChatList();
for (let i = 0; i < 2100; i++) lruList.recordHeight(`k-${i}`, `r-${i}`, 50, i);
check("measured height cache is bounded by LRU cap", Object.keys(lruList.heights).length <= 2000 && !("k-0" in lruList.heights) && ("k-2099" in lruList.heights));

s.cleanup();
process.exit(failed ? 1 : 0);
