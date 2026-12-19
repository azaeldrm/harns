import { ACTIVITY_DAYS } from "@harns/core/model/activity.js";
import { dailyUsage, dayKey } from "@harns/core/model/token-usage.js";
import { database } from "@/storage/db";
import { useMachines } from "@/stores";
import { useUsage } from "@/stores/usage";
import { links } from "./links";
import { RECENT_DAYS } from "./usage";
import { refreshUsage } from "./usage-controller";

jest.mock("@/storage/db", () => {
  const { nodeDriver } = require("@/testing/node-sqlite");
  const { MIGRATIONS } = require("@/storage/schema");
  const db = nodeDriver();
  for (const m of MIGRATIONS) db.execSync(m);
  return { database: () => db };
});

const b64 = (s: string) => Buffer.from(s).toString("base64");
const day1 = new Date(2026, 10, 29, 15, 0).getTime();
const day2 = new Date(2026, 10, 30, 9, 0).getTime();
const slotAt = (base: number, daysAgo: number, hour = 10) => {
  const d = new Date(base);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 15, 0, 0);
  return String(Math.floor(d.getTime() / 1000));
};

const machine = { id: "mx", name: "homelab-media", user: "a", hostKey: { alg: "ssh-ed25519", key: "K", sha256: "s" } } as never;

describe("usage controller", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    database().execSync("DELETE FROM usage_days; DELETE FROM usage_meta;");
    for (const m of [...useMachines.getState().machines]) useMachines.getState().forget(m.id);
    useUsage.getState().set({ byMachine: {}, at: null, errors: {}, quota: {}, activity: null });
    useMachines.getState().add(machine);
    useMachines.getState().setState("mx", "connected");
  });

  it("a machine that fails keeps its last reading, and the failure is noted", async () => {
    const keptSlots = { claude: { [slotAt(day1, 0)]: [10, 0, {}] as [number, number, Record<string, number>] } };
    useUsage.getState().set({ byMachine: { mx: keptSlots } });
    jest.spyOn(links, "service").mockReturnValue({ conn: { call: jest.fn(async () => { throw new Error("timed out"); }) } } as never);
    await refreshUsage(day1);
    expect(useUsage.getState().byMachine.mx).toEqual(keptSlots);
    expect(useUsage.getState().errors.mx).toBe("timed out");
    expect(useUsage.getState().at).toBe(day1);
  });

  it("reads ACTIVITY_DAYS once per local calendar day, then 14 days without dropping the year from memory, and full again the next day", async () => {
    const requestedDays: number[] = [];
    const call = jest.fn(async (_method: string, params: { argv: string[] }) => {
      if (params.argv.length >= 4) {
        const days = Number(params.argv[3]);
        requestedDays.push(days);
        const data = days >= ACTIVITY_DAYS
          ? { claude: { [slotAt(day1, 0)]: [1000, 100, { "claude-opus-5-5": 1000 }], [slotAt(day1, 45)]: [7000, 0, { "claude-sonnet-5-5": 7000 }] } }
          : { claude: { [slotAt(day1, 0)]: [1500, 150, { "claude-opus-5-5": 1500 }] } };
        return { code: 0, stdout: b64(JSON.stringify(data)), stderr: "" };
      }
      return { code: 0, stdout: b64("{}"), stderr: "" };
    });
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as never);

    // First read ever -> 14 days, then the full year.
    await refreshUsage(day1);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS]);
    expect(dailyUsage(useUsage.getState().byMachine, day1, 60).find((d: any) => d.fresh === 7000)).toBeDefined();
    expect(useUsage.getState().activity?.[dayKey(Number(slotAt(day1, 45)) * 1000)]).toEqual({ mx: 7000 });

    // Second read the same local calendar day -> 14 days, keeping the 45-day-old history in byMachine and activity.
    await refreshUsage(day1 + 5 * 60_000);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS, RECENT_DAYS]);
    const sixty = dailyUsage(useUsage.getState().byMachine, day1 + 5 * 60_000, 60);
    expect(sixty.at(-1)?.fresh).toBe(1500);
    expect(sixty.find((d: any) => d.fresh === 7000)).toBeDefined();
    expect(useUsage.getState().activity?.[dayKey(day1)]).toEqual({ mx: 1500 });

    // Next local calendar day -> full year again.
    await refreshUsage(day2);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS, RECENT_DAYS, RECENT_DAYS, ACTIVITY_DAYS]);
  });

  it("a year that can't be read still leaves the 14 days, notes no error, and is tried again an hour later", async () => {
    const requestedDays: number[] = [];
    let fail = true;
    const call = jest.fn(async (_method: string, params: { argv: string[] }) => {
      if (params.argv.length < 4) return { code: 0, stdout: b64("{}"), stderr: "" };
      const days = Number(params.argv[3]);
      if (params.argv[0] === "python3") requestedDays.push(days);
      if (fail && days === ACTIVITY_DAYS) throw new Error("timed out");
      return { code: 0, stdout: b64(JSON.stringify({ claude: { [slotAt(day1, 0)]: [500, 0] } })), stderr: "" };
    });
    jest.spyOn(links, "service").mockReturnValue({ conn: { call } } as never);

    await refreshUsage(day1);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS]);
    expect(useUsage.getState().errors.mx).toBeUndefined();
    expect(dailyUsage(useUsage.getState().byMachine, day1, 1)[0].fresh).toBe(500);

    fail = false;
    await refreshUsage(day1 + 5 * 60_000);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS, RECENT_DAYS]);
    await refreshUsage(day1 + 61 * 60_000);
    expect(requestedDays).toEqual([RECENT_DAYS, ACTIVITY_DAYS, RECENT_DAYS, RECENT_DAYS, ACTIVITY_DAYS]);
    await refreshUsage(day1 + 66 * 60_000);
    expect(requestedDays.at(-1)).toBe(RECENT_DAYS);
  });
});
