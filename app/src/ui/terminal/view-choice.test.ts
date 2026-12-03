import { initialView } from "./view-choice";

const s = { openAsChat: true, defaultView: "chat" as const };
describe("which view an agent opens in", () => {
  it("the kept view wins", () => expect(initialView("terminal", true, s)).toBe("terminal"));
  it("a readable agent opens as a chat by default", () => expect(initialView(undefined, true, s)).toBe("chat"));
  it("shells and programs without a reader open in their terminal", () => expect(initialView("chat", false, s)).toBe("terminal"));
  it("with 'open agents as a chat' off, terminal", () => expect(initialView(undefined, true, { openAsChat: false, defaultView: "chat" })).toBe("terminal"));
});
