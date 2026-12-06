import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { keepListing } from "@harns/core/model/sidebar/past-sessions.js";
import { migrate } from "@/storage/db";
import { memoryBacking } from "@/storage/backing";
import { nodeDriver } from "@/testing/node-sqlite";
import { PastStore, type KeptPast } from "@/services/past-sessions";
import { useMachines } from "@/stores";
import { usePast } from "@/stores/past";
import { PastScreen, age } from "./PastScreen";

const db = nodeDriver(); migrate(db);
const mockPast = new PastStore(db, memoryBacking(), () => ({ m1: "homelab-compute" }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, useFocusEffect: (fn: () => void) => { const { useEffect } = require("react"); useEffect(() => fn(), [fn]); } }));
jest.mock("@/services/past-controller", () => ({ refreshPast: jest.fn(async () => {}), PAST_REFRESH_MS: 30000, searchPast: (q: string) => mockPast.search(q) }));

// a fixed midday, so "5 hours ago" is today whatever time the tests run (just after midnight it was yesterday); only
// the clock is faked, timers run as usual
const NOON = new Date(); NOON.setHours(12, 0, 0, 0);
jest.useFakeTimers({ now: NOON, doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
const now = Date.now(), H = 3_600_000;
const items = [
  { a: "claude", id: "c1", title: "Explore-effort 0.9.0", cwd: "/srv/code/murmur", start: now - 6 * H, at: now - 5 * H, path: "/p/c1.jsonl" },
  { a: "codex", id: "x1", title: "Benchmarks for Maya", cwd: "/srv/homelab/docker", start: now - 30 * H, at: now - 26 * H, path: "/p/x1.jsonl" },
  { a: "pi", id: "p1", title: "diarization spike", cwd: "/srv/code/murmur", start: now - 80 * H, at: now - 79 * H, path: "/p/p1.jsonl" },
];

beforeAll(() => {
  const kept = keepListing({}, "m1", items, now) as KeptPast;
  mockPast.save(kept, "m1");
  usePast.getState().set({ kept, links: {} });
  useMachines.getState().add?.({ id: "m1", name: "homelab-compute", user: "azael", hostKey: { alg: "ssh-ed25519", key: "AAAA", sha256: "x" } } as never);
});

describe("Past tab", () => {
  it("groups by day, and an offline machine's sessions show dimmed", async () => {
    const v = await render(<PastScreen />);
    expect(v.getByText("Today")).toBeTruthy();
    expect(v.getByText("Yesterday")).toBeTruthy();
    const row = v.getByLabelText("session Explore-effort 0.9.0");
    expect(StyleSheet.flatten(typeof row.props.style === "function" ? row.props.style({ pressed: false }) : row.props.style).opacity).toBe(0.45);
  });
  it("searching 'murmur' offline finds the two sessions in that folder (AC 25)", async () => {
    const v = await render(<PastScreen />);
    await act(async () => fireEvent.changeText(v.getByLabelText("Search sessions"), "murmur"));
    expect(v.queryByLabelText("session Explore-effort 0.9.0")).toBeTruthy();
    expect(v.queryByLabelText("session diarization spike")).toBeTruthy();
    expect(v.queryByLabelText("session Benchmarks for Maya")).toBeNull();
  });
  it("ages read like the mockup", () => {
    expect([age(now - 5 * 60_000, now), age(now - 2 * H, now), age(now - 50 * H, now)]).toEqual(["5m", "2h", "2d"]);
  });
});
