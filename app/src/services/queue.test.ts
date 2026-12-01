import { drain, queue, queueMessage, queuedFor, removeQueued } from "./queue";
import { useTerminals } from "@/stores/terminals";

const mockSend = jest.fn(async () => "typed");
jest.mock("@/services/send", () => ({ send: (...a: unknown[]) => mockSend(...(a as [])) }));
jest.mock("@/services/links", () => ({ links: { service: () => ({ conn: {} }) } }));
jest.mock("@/storage/mmkv", () => ({ mmkvBacking: () => require("@/storage/backing").memoryBacking() }));

const status = (state: string) => useTerminals.getState().set("m", { seq: 1, terminals: { "7": { address: "7", status: { state } } } });

describe("messages queued for after a turn", () => {
  beforeEach(() => { mockSend.mockClear(); for (const o of queue.owners()) queue.put(o, []); });

  it("waits while the agent works, then sends one per turn, oldest first", async () => {
    status("working");
    queueMessage("m/7", { text: "first", imagePaths: [], program: "claude-code" });
    queueMessage("m/7", { text: "second", imagePaths: [], program: "claude-code" });
    await drain(1000);
    expect(mockSend).not.toHaveBeenCalled();
    status("idle");
    await drain(2000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect((mockSend.mock.calls[0] as any[])[1]).toMatchObject({ terminal: "7", text: "first" });
    await drain(3000); // the agent hasn't started on "first" yet: "second" waits
    expect(mockSend).toHaveBeenCalledTimes(1);
    status("working"); await drain(4000);
    status("idle"); await drain(5000);
    expect((mockSend.mock.calls[1] as any[])[1]).toMatchObject({ text: "second" });
    expect(queuedFor("m/7")).toEqual([]);
  });

  it("can drop a queued message before it goes", async () => {
    status("working");
    queueMessage("m/7", { text: "never mind", imagePaths: [], program: null });
    removeQueued("m/7", 0);
    status("idle"); await drain(9000);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("an unconfirmed send (slow link) isn't queued again, so it can't be typed twice", async () => {
    mockSend.mockImplementationOnce(async () => { throw Object.assign(new Error("timed out"), { code: "unconfirmed" }); });
    status("idle");
    queueMessage("m/7", { text: "once", imagePaths: [], program: null });
    await drain(20_000);
    expect(queuedFor("m/7")).toEqual([]);
  });
});
