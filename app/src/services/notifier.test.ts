import { AppState } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { useSettings, useTerminals } from "@/stores";

let reply: (v: any) => void = () => {};
jest.mock("./links", () => ({ links: { service: () => ({ conn: { call: () => new Promise((r) => { reply = r; }) } }) } }));
import { Notifier } from "./needs-you";

const term = (state: string) => ({ address: "t1", title: "fix tests", created_ms: 1, foreground: { argv: ["claude"] }, status: { state, app: "claude" } });
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

describe("Notifier", () => {
  it("an agent that unblocks while its prompt is read gets no notification (R8)", async () => {
    Object.defineProperty(AppState, "currentState", { value: "background", configurable: true });
    useSettings.setState({ notifyNeedsYou: true } as any);
    new Notifier().start();
    useTerminals.setState({ byMachine: { m1: { seq: 1, terminals: { t1: term("working") } } } } as any);
    useTerminals.setState({ byMachine: { m1: { seq: 2, terminals: { t1: term("blocked") } } } } as any);
    useTerminals.setState({ byMachine: { m1: { seq: 3, terminals: { t1: term("working") } } } } as any);
    reply({ text: "Do you want to proceed?\n❯ 1. Yes\n  2. No" });
    await flush(); await flush();
    expect(HarnsSsh.notify).not.toHaveBeenCalled();
  });
});
