import { HarnsBridge } from "harns-bridge";
import { HarnsPhone } from "harns-phone";
import { drafts } from "@/services/drafts";
import { queue } from "@/services/queue";
import { useMachines, useSettings } from "@/stores";
import { DEFAULT_SETTINGS } from "@/stores/settings";
import { answerDumps, stateDump } from "./state-dump";

jest.mock("@/storage/db", () => ({ database: () => ({ getFirstSync: () => ({ n: 7 }) }) }));
jest.mock("@/storage/mmkv", () => { const b = jest.requireActual("@/storage/backing").memoryBacking(); return { mmkvBacking: () => b }; });

const SECRET = "SECRET";
const machine = { id: "hilltop", name: "hilltop", user: "amber", hostKey: { alg: SECRET, key: SECRET, sha256: SECRET }, hcPath: SECRET, coreId: SECRET, addedMs: 5, password: SECRET, token: SECRET };

beforeEach(() => {
  jest.clearAllMocks();
  useMachines.setState({ machines: [machine], states: { hilltop: { state: "connected", detail: SECRET } } });
});

it("has the settings, machines and counts, and nothing that isn't on the list", () => {
  useSettings.setState({ apiKey: SECRET } as never);
  drafts.set("hilltop/t1@5", SECRET);
  queue.add("hilltop/t1@5", { text: SECRET, imagePaths: [SECRET], program: null });
  queue.add("hilltop/t1@5", { text: SECRET, imagePaths: [], program: null });
  const dump = stateDump();
  expect(dump).toEqual({
    app: { version: null, commit: null, thisPhone: false },
    settings: DEFAULT_SETTINGS,
    machines: [{ id: "hilltop", name: "hilltop", user: "amber", addedMs: 5, state: "connected" }],
    counts: { drafts: 1, queuedMessages: 2, cachedChats: 7 },
    thisPhone: null,
  });
  expect(JSON.stringify(dump)).not.toContain(SECRET);
});

it("says how This phone is, in a build that has it", () => {
  jest.mocked(HarnsPhone.hasToolset).mockReturnValue(true);
  jest.mocked(HarnsPhone.status).mockReturnValue({ unpacked: true, commands: ["pi"] });
  useMachines.setState({ machines: [{ ...machine, id: "this-phone", local: true }], states: { "this-phone": { state: "connected" } } });
  expect(stateDump().thisPhone).toEqual({ toolsUnpacked: true, hcConnected: true, harnesses: ["pi"] });
  jest.mocked(HarnsPhone.hasToolset).mockReturnValue(false);
});

it("answers dumpsys by id, with an error when the state can't be read", () => {
  answerDumps();
  const ask = jest.mocked(HarnsBridge.addListener as jest.Mock).mock.calls.find(([e]) => e === "onDump")![1];
  expect(HarnsBridge.listenForDumps).toHaveBeenCalled();
  ask({ id: "d1" });
  expect(JSON.parse(jest.mocked(HarnsBridge.respondToDump as jest.Mock).mock.calls[0][1]).machines).toHaveLength(1);
  jest.mocked(HarnsPhone.hasToolset).mockImplementationOnce(() => { throw new Error(SECRET); });
  ask({ id: "d2" });
  expect(HarnsBridge.respondToDump).toHaveBeenLastCalledWith("d2", expect.not.stringContaining(SECRET));
});
