import { router } from "expo-router";
import { useAttachments } from "@/stores/attachments";
import { useUi } from "@/stores/ui";
import { useTerminals } from "@/stores/terminals";
import { deliverShare, shareSummary, shareTargets } from "./share";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-file-system", () => ({ File: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: {}, SaveFormat: {} }));

const term = (address: string, app: string | null, state = "idle", created = 0) =>
  ({ address, status: { state, app }, foreground: { name: app ?? "bash", cwd: "/w/harns" }, created_ms: created });

describe("sharing into harns", () => {
  const machines = [{ id: "a", name: "homelab" }, { id: "b", name: "compute" }];
  const byMachine = {
    a: { seq: 1, terminals: { "1": term("1", "claude", "idle", 10), "2": term("2", null), "3": term("3", "pi", "working", 5) } },
    b: { seq: 1, terminals: { "9": term("9", "codex", "idle", 20) } },
  };

  it("offers every running agent across machines, not plain terminals", () => {
    const list = shareTargets(machines, byMachine);
    expect(list.map((x) => `${x.machine}/${x.address}`).sort()).toEqual(["a/1", "a/3", "b/9"]);
    expect(list.find((x) => x.address === "9")?.machineName).toBe("compute");
  });

  it("puts the last opened agent first, then busy ones, then the newest", () => {
    expect(shareTargets(machines, byMachine, "a/1").map((x) => x.address)).toEqual(["1", "3", "9"]);
    expect(shareTargets(machines, byMachine).map((x) => x.address)).toEqual(["3", "9", "1"]);
  });

  it("is empty while a machine hasn't reported", () => {
    expect(shareTargets(machines, {})).toEqual([]);
  });

  it("names what's shared", () => {
    expect(shareSummary({ files: [{ name: "photo.jpg" }], text: "" })).toBe("photo.jpg");
    expect(shareSummary({ files: [{ name: "a" }, { name: "b" }], text: "see" })).toBe("2 files and text");
    expect(shareSummary({ files: [], text: "a link" })).toBe("text");
  });
});

describe("delivering a share", () => {
  it("opens the picked agent selected, with the text in its message and an unreadable file marked", async () => {
    useTerminals.getState().set("a", { seq: 1, terminals: { "7": { address: "7", created_ms: 5 } } } as any);
    await deliverShare({ files: [{ name: "x.png", error: "no access" }], text: "look" }, { machine: "a", address: "7" });
    expect(useUi.getState().selected).toBe("a/7");
    expect(router.push).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "a", address: "7" } });
    expect(useAttachments.getState().paste["a/7@5"]).toBe("look");
    expect(useAttachments.getState().bySession["a/7@5"]).toEqual([{ name: "x.png", uploading: false, error: "no access" }]);
  });
});
