import { links } from "@/services/links";
import { agentMenu } from "./agent-menu";

jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));

const term = { address: "t1", cwd: "/srv/code/x", labels: {}, foreground: { name: "claude" }, status: { app: "claude-code", state: "idle" } };
const item = (id: string, done: () => void) => agentMenu("m1", "t1", term, { done, rename: jest.fn() }).flat().find((r) => r.id === id)!;

describe("an agent's menu while its machine's link is down", () => {
  beforeEach(() => { jest.spyOn(links, "service").mockReturnValue({ conn: null } as never); });
  it.each(["pin", "interrupt", "copy"])("%s still closes the menu", async (id) => {
    const done = jest.fn();
    item(id, done).onPress();
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toHaveBeenCalledTimes(1);
  });
});
