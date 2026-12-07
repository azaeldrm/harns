import { dailyUsage } from "@harns/core/model/token-usage.js";
import { migrate } from "@/storage/db";
import { nodeDriver } from "@/testing/node-sqlite";
import { bars, percentLeft, readQuota, UsageStore, type Slots } from "./usage";

const now = new Date(2026, 10, 29, 15, 0).getTime();
const slot = (daysAgo: number, hour: number) => String(Math.floor(new Date(2026, 10, 29 - daysAgo, hour, 15).getTime() / 1000));
const slots: Slots = {
  claude: { [slot(0, 9)]: [1000, 500], [slot(0, 14)]: [600, 0], [slot(1, 10)]: [400, 100] },
  codex: { [slot(0, 11)]: [200, 50], [slot(3, 8)]: [900, 0] },
};
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("usage", () => {
  it("stored days give back the same 14 days as the quarter hours they came from", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    s.save("m1", slots, now);
    const fromDb = dailyUsage(s.load(), now, 14);
    const direct = dailyUsage({ m1: slots }, now, 14);
    expect(fromDb.map((d: any) => [d.key, d.fresh, d.cached, d.harnesses])).toEqual(direct.map((d: any) => [d.key, d.fresh, d.cached, d.harnesses]));
    expect(fromDb.at(-1)).toMatchObject({ fresh: 1800, today: true });
  });

  it("a newer reading replaces a machine's rows, other machines' stay", () => {
    const db = nodeDriver(); migrate(db);
    const s = new UsageStore(db);
    s.save("m1", slots, now); s.save("m2", { pi: { [slot(0, 9)]: [5, 0] } }, now);
    s.save("m1", { claude: { [slot(0, 9)]: [7, 0] } }, now);
    const days = dailyUsage(s.load(), now, 14);
    expect(days.at(-1)!.harnesses).toEqual({ claude: { fresh: 7, cached: 0 }, pi: { fresh: 5, cached: 0 } });
  });

  it("bars are each day's share of the busiest day; today is marked", () => {
    const cols = bars(dailyUsage({ m1: slots }, now, 14), ["claude", "codex", "opencode", "pi"]);
    const today = cols.at(-1)!;
    expect(today.today).toBe(true);
    expect(today.parts).toEqual([{ harness: "claude", share: 1600 / 1800 }, { harness: "codex", share: 200 / 1800 }]);
    expect(cols.at(-4)!.parts).toEqual([{ harness: "codex", share: 900 / 1800 }]);
    expect(cols.filter((c) => c.today)).toHaveLength(1);
  });
});

describe("quota", () => {
  const probe = { Claude: { fiveHour: { used: 38, resetsAt: 2_000_000_000 }, sevenDay: { used: 29, resetsAt: 2_000_100_000 } }, Codex: { error: "Signed out" } };
  it("reads Claude Code's windows from the first machine, and asks the next one for what it couldn't give", async () => {
    const first = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify(probe)) })) };
    const second = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ Codex: { fiveHour: { used: 16, resetsAt: 2_000_000_000 }, sevenDay: { used: 10, resetsAt: null } } })) })) };
    const q = await readQuota([first, second]);
    expect(percentLeft(q.Claude.fiveHour, 1_900_000_000)).toBe(62);
    expect(percentLeft(q.Claude.sevenDay, 1_900_000_000)).toBe(71);
    expect(percentLeft(q.Codex.fiveHour, 1_900_000_000)).toBe(84);
    const wanted = ((second.call.mock.calls[0] as any)[1].argv[2] as string).split("\n").find((l) => l.startsWith("wanted"));
    expect(wanted).toBe('wanted = json.loads("[\\"Codex\\",\\"Antigravity\\"]")'); // only asked for what's missing
  });
  it("Antigravity's limits come with the model group it counts apart", async () => {
    const agy = { fiveHour: { used: 43.5, resetsAt: 2_000_000_000 }, sevenDay: { used: 12, resetsAt: 2_000_100_000 },
      also: [{ name: "Claude and GPT models", fiveHour: { used: 0.3, resetsAt: 2_000_000_000 }, sevenDay: { used: 0.2, resetsAt: 2_000_100_000 } }] };
    const conn = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ ...probe, Codex: probe.Claude, Antigravity: agy })) })) };
    const q = await readQuota([conn]);
    expect(percentLeft(q.Antigravity.fiveHour, 1_900_000_000)).toBe(57);
    expect(q.Antigravity.also?.[0]).toMatchObject({ name: "Claude and GPT models" });
    expect(percentLeft(q.Antigravity.also?.[0].sevenDay, 1_900_000_000)).toBe(100);
  });
  it("a machine with agy that doesn't answer isn't passed off as agy not installed by another machine", async () => {
    const away = { call: jest.fn(async () => { throw new Error("timed out"); }) };
    const without = { call: jest.fn(async () => ({ code: 0, stdout: b64(JSON.stringify({ ...probe, Codex: probe.Claude, Antigravity: { error: "Not installed" } })) })) };
    expect((await readQuota([away, without])).Antigravity.error).toBe("No answer");
    expect((await readQuota([without, away])).Antigravity.error).toBe("No answer");
    expect((await readQuota([without])).Antigravity.error).toBe("Not installed");
  });
  it("a window whose reset has passed shows all of it left", () => {
    expect(percentLeft({ used: 90, resetsAt: 100 }, 200)).toBe(100);
  });
  it("no machine answering is said plainly", async () => {
    const q = await readQuota([]);
    expect(q.Claude.error).toBe("No machine answered");
  });
});
