import { ACTIVITY_DAYS } from "@harns/core/model/activity.js";
import { modelMix } from "@harns/core/model/stats.js";
import { dailyUsage, dayKey } from "@harns/core/model/token-usage.js";
import { migrate } from "@/storage/db";
import { nodeDriver } from "@/testing/node-sqlite";
import { RECENT_DAYS, readQuota, UsageStore, type Slots } from "./usage";

const now = new Date(2026, 10, 29, 15, 0).getTime();
const slot = (daysAgo: number, hour = 10) => {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 15, 0, 0);
  return String(Math.floor(d.getTime() / 1000));
};
const slots: Slots = {
  claude: {
    [slot(0, 9)]: [1000, 500, { "claude-opus-5-5": 700, "claude-sonnet-5-5": 300 }],
    [slot(0, 14)]: [600, 0, { "claude-opus-5-5": 600 }],
    [slot(1, 10)]: [400, 100, { "claude-sonnet-5-5": 400 }],
  },
  codex: {
    [slot(0, 11)]: [200, 50, { "gpt-6.1-sol": 200 }],
    [slot(3, 8)]: [900, 0, { "gpt-6.1-sol": 900 }],
  },
};
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("usage", () => {
  it("stored days give back the same 14 days and per-model totals as the quarter hours they came from", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    s.save("m1", slots, now);
    const loaded = s.load();
    const fromDb = dailyUsage(loaded, now, 14);
    const direct = dailyUsage({ m1: slots }, now, 14);
    expect(fromDb.map((d: any) => [d.key, d.fresh, d.cached, d.harnesses])).toEqual(direct.map((d: any) => [d.key, d.fresh, d.cached, d.harnesses]));
    expect(fromDb.at(-1)).toMatchObject({ fresh: 1800, today: true });
    expect(modelMix(loaded, now, 14)).toEqual(modelMix({ m1: slots }, now, 14));
  });

  it("models survive a restart into a fresh UsageStore", () => {
    const db = nodeDriver(); migrate(db);
    new UsageStore(db).save("m1", {
      claude: {
        [slot(0, 9)]: [1500, 200, { "claude-opus-5-5": 1500 }],
        [slot(25, 11)]: [5000, 400, { "claude-sonnet-5-5": 3000, "claude-opus-5-5": 2000 }],
      },
    }, now, ACTIVITY_DAYS);
    const reopened = new UsageStore(db).load();
    const claudeDays = Object.values(reopened.m1.claude);
    expect(claudeDays).toHaveLength(2);
    expect(claudeDays.every((v) => v.length === 3 && typeof v[2] === "object")).toBe(true);
    expect(modelMix(reopened, now, 30).map((m: any) => [m.name, m.fresh])).toEqual([
      ["Opus 5.5", 3500],
      ["Sonnet 5.5", 3000],
    ]);
  });

  it("backfills models on an older v3 row when a full read finds the same fresh total with models", () => {
    const db = nodeDriver(); migrate(db);
    const oldDay = dayKey(Number(slot(25, 10)) * 1000);
    db.runSync("INSERT INTO usage_days (machine_id, day, harness, fresh, cached) VALUES (?, ?, ?, ?, ?)", "m1", oldDay, "claude", 2500, 100);
    const s = new UsageStore(db);
    s.save("m1", { claude: { [slot(25, 10)]: [2500, 100, { "claude-opus-5-5": 2500 }] } }, now, ACTIVITY_DAYS);
    expect(modelMix({ m1: s.loadMachine("m1") }, now, 30).map((m: any) => [m.name, m.fresh])).toEqual([["Opus 5.5", 2500]]);
  });

  it("replaces rows inside the last 14 days while preserving earlier days and other machines", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    s.save("m1", {
      claude: { [slot(0, 9)]: [1000, 500], [slot(25, 10)]: [4000, 100, { "claude-opus-5-5": 4000 }] },
      codex: { [slot(0, 11)]: [200, 50] },
    }, now, ACTIVITY_DAYS);
    s.save("m2", { pi: { [slot(0, 9)]: [5, 0] } }, now, RECENT_DAYS);
    // A 14-day read replaces m1's last 14 days (dropping codex and shrinking claude today) without touching day 25 or m2.
    s.save("m1", { claude: { [slot(0, 9)]: [7, 0] } }, now, RECENT_DAYS);
    const loaded = s.load();
    const recent = dailyUsage(loaded, now, 14);
    expect(recent.at(-1)!.harnesses).toEqual({ claude: { fresh: 7, cached: 0 }, pi: { fresh: 5, cached: 0 } });
    const month = dailyUsage(loaded, now, 30);
    expect(month.find((d: any) => d.fresh === 4000)?.harnesses).toEqual({ claude: { fresh: 4000, cached: 100 } });
    expect(modelMix(loaded, now, 30).map((m: any) => [m.name, m.fresh])).toEqual([["Opus 5.5", 4000]]);
  });

  it("for days older than 14 inside a full read, keeps whichever row has more fresh tokens per harness", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    s.save("m1", {
      claude: {
        [slot(20, 10)]: [5000, 100, { "claude-opus-5-5": 5000 }],
        [slot(30, 10)]: [2000, 50, { "claude-sonnet-5-5": 2000 }],
      },
      codex: {
        [slot(20, 10)]: [800, 10, { "gpt-6.1-sol": 800 }],
      },
    }, now, ACTIVITY_DAYS);

    // Later full read: day 20 claude log shrank, day 20 codex log was deleted, day 30 claude log grew.
    s.save("m1", {
      claude: {
        [slot(20, 10)]: [1200, 20, { "claude-opus-5-5": 1200 }],
        [slot(30, 10)]: [3500, 90, { "claude-sonnet-5-5": 3500 }],
      },
    }, now, ACTIVITY_DAYS);

    const m1 = s.loadMachine("m1");
    const days = dailyUsage({ m1 }, now, 40);
    const day20 = days[days.length - 1 - 20];
    const day30 = days[days.length - 1 - 30];
    expect(day20.harnesses).toEqual({
      claude: { fresh: 5000, cached: 100 },
      codex: { fresh: 800, cached: 10 },
    });
    expect(day30.harnesses).toEqual({ claude: { fresh: 3500, cached: 90 } });
    expect(modelMix({ m1 }, now, 40).map((m: any) => [m.name, m.fresh])).toEqual([
      ["Opus 5.5", 5000],
      ["Sonnet 5.5", 3500],
      ["GPT 6.1 Sol", 800],
    ]);
  });

  it("drops days older than ACTIVITY_DAYS while keeping the oldest day inside ACTIVITY_DAYS", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    const keptDay = dayKey(Number(slot(ACTIVITY_DAYS - 1, 10)) * 1000);
    const droppedDay = dayKey(Number(slot(ACTIVITY_DAYS, 10)) * 1000);
    db.runSync("INSERT INTO usage_days (machine_id, day, harness, fresh, cached) VALUES (?, ?, ?, ?, ?)", "m1", keptDay, "claude", 100, 0);
    db.runSync("INSERT INTO usage_days (machine_id, day, harness, fresh, cached) VALUES (?, ?, ?, ?, ?)", "m1", droppedDay, "claude", 999, 0);

    s.save("m1", { claude: { [slot(0, 10)]: [50, 0] } }, now, RECENT_DAYS);
    const rows = db.getAllSync<{ day: string }>("SELECT day FROM usage_days WHERE machine_id = ? ORDER BY day", "m1").map((r) => r.day);
    expect(rows).toContain(keptDay);
    expect(rows).not.toContain(droppedDay);
  });

  it("records lastFullDay only for a full-year save", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    expect(s.lastFullDay("m1")).toBeNull();
    s.save("m1", slots, now, RECENT_DAYS);
    expect(s.lastFullDay("m1")).toBeNull();
    s.save("m1", slots, now, ACTIVITY_DAYS);
    expect(s.lastFullDay("m1")).toBe(dayKey(now));
  });
});

describe("quota", () => {
  const probe = { Claude: { fiveHour: { used: 38, resetsAt: 2_000_000_000 }, sevenDay: { used: 29, resetsAt: 2_000_100_000 } }, Codex: { error: "Signed out" } };
  it("reads Claude Code's windows from the first machine, and asks the next one for what it couldn't give", async () => {
    const first = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify(probe)) })) };
    const second = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ Codex: { fiveHour: { used: 16, resetsAt: 2_000_000_000 }, sevenDay: { used: 10, resetsAt: null } } })) })) };
    const q = await readQuota([first, second]);
    expect(q.Claude.fiveHour).toEqual({ used: 38, resetsAt: 2_000_000_000 });
    expect(q.Claude.sevenDay).toEqual({ used: 29, resetsAt: 2_000_100_000 });
    expect(q.Codex.fiveHour).toEqual({ used: 16, resetsAt: 2_000_000_000 });
    const wanted = ((second.call.mock.calls[0] as any)[1].argv[2] as string).split("\n").find((l) => l.startsWith("wanted"));
    expect(wanted).toBe('wanted = json.loads("[\\"Codex\\",\\"Antigravity\\",\\"OpenCode\\"]")');
  });
  it("Antigravity's limits keep 5-hour and weekly windows without extra model-group lines", async () => {
    const agy = {
      fiveHour: { used: 43.5, resetsAt: 2_000_000_000 },
      sevenDay: { used: 12, resetsAt: 2_000_100_000 },
      also: [{ name: "Claude and GPT models", fiveHour: { used: 0.3, resetsAt: 2_000_000_000 }, sevenDay: { used: 0.2, resetsAt: 2_000_100_000 } }],
    };
    const conn = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ ...probe, Codex: probe.Claude, Antigravity: agy })) })) };
    const q = await readQuota([conn]);
    expect(q.Antigravity.fiveHour).toEqual({ used: 43.5, resetsAt: 2_000_000_000 });
    expect(q.Antigravity.sevenDay).toEqual({ used: 12, resetsAt: 2_000_100_000 });
    expect("also" in q.Antigravity).toBe(false);
  });
  it("a machine with agy that doesn't answer isn't passed off as agy not installed by another machine", async () => {
    const away = { call: jest.fn(async () => { throw new Error("timed out"); }) };
    const without = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ ...probe, Codex: probe.Claude, Antigravity: { error: "Not installed" } })) })) };
    expect((await readQuota([away, without])).Antigravity.error).toBe("No answer");
    expect((await readQuota([without, away])).Antigravity.error).toBe("No answer");
    expect((await readQuota([without])).Antigravity.error).toBe("Not installed");
  });
  it("no machine answering is said plainly", async () => {
    const q = await readQuota([]);
    expect(q.Claude.error).toBe("No machine answered");
  });
});
