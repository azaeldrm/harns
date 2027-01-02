import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keepActivity } from "../model/activity.js";
import { machineRows } from "../model/stats.js";
import { rangeColor, remainingColor } from "../model/tones.js";
import { MODEL_STYLES, STATS_PARTS, activityColor, activityDetail, activityView, containersView, limitsView, machinesView, modelColors, modelSpanView, modelStyle, modelsOver, modelsView, partOn, todayView, tokenFigures, weekView } from "../model/stats-parts.js";

const themes = JSON.parse(readFileSync(new URL("../tokens/themes.json", import.meta.url), "utf8")).themes;
const t = themes.lively.colors;
const now = new Date(2026, 11, 9, 15, 0).getTime();
const slot = (daysAgo) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); return String(Math.floor(d.getTime() / 900000) * 900); };
const hours = {
  pc: { claude: { [slot(0)]: [1000, 0, { "claude-opus-5-5": 1000 }], [slot(1)]: [2000, 0, { "claude-opus-5-5": 2000 }], [slot(20)]: [5000, 0, { "gpt-6.1-sol": 5000 }] } },
  box: { pi: { [slot(0)]: [500, 0, { "qwen3.8-27b": 500 }] } },
};

test("the catalogue: seven parts in order, all on but Containers and the week, each with its words and setting", () => {
  assert.deepEqual(STATS_PARTS.map((p) => p.id), ["today", "limits", "activity", "models", "machines", "containers", "week"]);
  assert.deepEqual(STATS_PARTS.filter((p) => !partOn(p, undefined)).map((p) => p.id), ["containers", "week"]);
  for (const p of STATS_PARTS) {
    assert.ok(p.title && p.label && p.about);
    assert.equal(p.key, `harness.stats.${p.id}`);
    assert.equal(partOn(p, true), true);
    assert.equal(partOn(p, false), false);
    assert.doesNotMatch(p.touch ?? p.about, /tooltip/, "a phone has no tooltips");
  }
});

test("a saved style or span that isn't one gives the default", () => {
  assert.equal(modelStyle("bars"), "bars");
  assert.equal(modelStyle("pie"), MODEL_STYLES[0].id);
  assert.deepEqual(modelSpanView(undefined), { span: "14", label: "14 days", next: "30", hint: "Show 30 days" });
  assert.equal(modelSpanView(30).span, "30");
  assert.equal(modelSpanView("year").next, "14");
  assert.equal(modelSpanView("decade").span, "14");
});

test("the figures are worked out again only for a new reading or a new day", () => {
  const first = tokenFigures(null, hours, 1, now);
  assert.equal(tokenFigures(first, hours, 1, now + 1000), first);
  assert.notEqual(tokenFigures(first, hours, 2, now), first);
  assert.notEqual(tokenFigures(first, hours, 1, now + 86400000), first);
  assert.equal(modelsOver(first, "14"), modelsOver(first, "14"));
  assert.deepEqual(modelsOver(first, "30").map((m) => m.name), ["GPT 6.1 Sol", "Opus 5.5", "Qwen3.8 27B"]);
});

test("today: four figures, and each day's share of the busiest with its words", () => {
  const v = todayView(t, tokenFigures(null, hours, 1, now), { working: 2, blocked: 1 });
  assert.deepEqual(v.figures.map((f) => [f.value, f.label]), [["2K", "so far"], ["250", "14-day avg"], ["2", "working"], ["1", "need you"]]);
  assert.equal(v.figures[3].color, t.blocked);
  assert.equal(todayView(t, tokenFigures(null, null, 1, now), { working: 0, blocked: 0 }).figures[3].color, t.foreground);
  assert.equal(v.bars.length, 14);
  assert.deepEqual([v.bars[12].share, v.bars[13].share, v.bars[0].share], [1, 0.75, 0]);
  assert.equal(v.bars[12].detail, "Tue 8: 2K tokens");
  assert.deepEqual([v.bars[13].today, v.bars[13].opacity, v.bars[12].opacity, v.bars[0].opacity], [true, 1, 0.45, 0.25]);
  assert.deepEqual([v.from, v.to], ["Thu 26", "today"]);
});

test("limits: services some machine has, what is left, its reset, and why one couldn't be read", () => {
  const s = now / 1000;
  const v = limitsView(t, {
    Claude: { fiveHour: { used: 90, resetsAt: s + 3600 }, sevenDay: { used: 40, resetsAt: s - 1 } },
    Codex: { error: "Signed out" }, Antigravity: { error: "Not installed" },
    OpenCode: { fiveHour: { used: 5, resetsAt: s + 7200 }, sevenDay: { used: 26, resetsAt: s + 86400 } },
  }, s);
  assert.deepEqual(v.map((r) => [r.name, r.program, r.error]), [["Claude Code", "claude-code", null], ["Codex", "codex", "Signed out"], ["OpenCode", "opencode", null]]);
  const [five, week] = v[0].windows;
  assert.deepEqual([five.left, five.text, five.detail], [10, "10%", "Claude 5h: 10% left · resets in 1h 0m"]);
  assert.equal(five.color, remainingColor(t, 10));
  assert.deepEqual([week.left, week.detail], [100, "Claude 7d: 100% left"], "past its reset nothing is used");
  assert.deepEqual([v[1].windows[0].left, v[1].windows[0].text, v[1].windows[0].detail], [null, "–", "Codex 5h: unavailable"]);
  assert.deepEqual(limitsView(t, undefined), []);
});

test("activity: the weeks asked for, the year's total, and a square's colour and words", () => {
  const kept = keepActivity(null, hours, now);
  const v = activityView(null, kept, 10, now);
  assert.equal(v.weeks.length, 10);
  assert.equal(v.note, "9K this year");
  assert.equal(activityView(v, kept, 10, now), v);
  assert.notEqual(activityView(v, kept, 11, now), v);
  const day = v.weeks.flat().filter(Boolean).at(-1);
  assert.equal(activityDetail(day), "Wed 9 Dec: 2K tokens");
  assert.equal(activityDetail({ ...day, tokens: 0 }), "Wed 9 Dec: no activity");
  assert.equal(activityColor(t, { level: 0 }), t.raised);
  assert.equal(activityColor(t, { level: 4 }).toLowerCase(), t.accent.toLowerCase());
});

const model = (i, fresh, family = "other") => ({ key: `m${i}`, name: `M${i}`, family, fresh });
test("models: past six, or the lines there are, fold into Other; shares are of every token", () => {
  const all = Array.from({ length: 8 }, (_, i) => model(i, 80 - i * 10));
  const v = modelsView(t, all);
  assert.deepEqual(v.rows.map((r) => r.name), ["M0", "M1", "M2", "M3", "M4", "M5", "Other"]);
  assert.deepEqual([v.rows[0].share, v.rows[0].width, v.rows[6].fresh, v.rows[6].color], ["22%", 100, 30, t.dim]);
  assert.equal(v.rows[0].detail, "M0: 22% · 80 tokens");
  const three = modelsView(t, all, 3);
  assert.deepEqual(three.rows.map((r) => r.fresh), [80, 70, 210]);
  assert.equal(three.rows[2].name, "Other");
  assert.equal(modelsView(t, all.slice(0, 2)).rows.length, 2);
  assert.deepEqual(modelsView(t, []), { empty: "No model named in this span yet.", rows: [] });
});

test("a model is coloured by its maker, a maker's later ones in steps of it", () => {
  const [a, b, c] = modelColors(t, [model(0, 3, "anthropic"), model(1, 2, "anthropic"), model(2, 1, "openai")]);
  assert.deepEqual([a, c], ["#d97757", "#8b9cf7"]);
  assert.notEqual(b, a);
});

test("machines: agents in words, the busiest GPU, and unknown readings", () => {
  const rows = machineRows([{ name: null, layout: "ready" }, { name: "box", layout: "ready" }, { name: "off", layout: "connecting" }],
    [{ address: "t1", status: "working" }, { address: "box/t2", status: "blocked" }, { address: "box/t3", status: "idle" }], [],
    { "@local": { cpu: 7.4, memory: 50, gpu: ["a, 10", "b, 80"], at: now } }, now);
  const v = machinesView(t, rows, "desk");
  assert.equal(v.note, "2 of 3 online");
  assert.deepEqual(v.rows.map((r) => [r.name, r.isLocal, r.agents]), [["desk", true, "1 agent · 1 working"], ["box", false, "2 agents · 1 need you"], ["off", false, "offline"]]);
  assert.deepEqual([v.rows[0].cpu.text, v.rows[0].cpu.short, v.rows[0].gpu.value, v.rows[0].gpu.color], ["7%", "07%", 80, rangeColor(t, 0.8)]);
  assert.deepEqual([v.rows[1].cpu.text, v.rows[1].cpu.detail, v.rows[1].gpu], ["–", "cpu: unavailable", null]);
  assert.equal(v.rows[1].agentsColor, t.blocked);
  assert.equal(machinesView(t, rows).rows[0].name, "This computer");
});

test("containers: reading, none, and each machine's with its health", () => {
  assert.equal(containersView(t, null).message, "Reading…");
  assert.equal(containersView(t, [{ name: "a", missing: true }]).message, "No machine here has Docker.");
  const c = (name, health) => ({ name, image: `i/${name}`, up: "Up 3 hours", health });
  const v = containersView(t, [{ name: "a", list: [c("x", "unhealthy"), c("y", "starting"), c("z", null)] }, { name: null, error: "no daemon" }, { name: "b", missing: true }], "desk");
  assert.equal(v.note, "3 running");
  assert.deepEqual(v.machines.map((m) => [m.name, m.summary, m.detail]), [["a", "3 running · 1 unhealthy", null], ["desk", "can't read Docker", "no daemon"]]);
  assert.deepEqual(v.machines[0].rows.map((r) => r.color), [t.blocked, t.working ?? t.accent, t.accent]);
  assert.equal(v.machines[0].rows[0].detail, "i/x");
});

test("the week: each harness against the busiest", () => {
  const v = weekView(t, tokenFigures(null, hours, 1, now).week);
  assert.deepEqual(v.map((h) => [h.name, h.tokens, Math.round(h.width)]), [["Claude Code", "3K", 100], ["Pi", "500", 17]]);
  assert.deepEqual(weekView(t, []), []);
});
