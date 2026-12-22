import type { Key } from "@/services/key-table";
import { boxKey, chatKey } from "./keys";

describe("the chat screen's keys", () => {
  const on = { mode: "chat", readable: true, menu: false, working: false, leaves: false } as const;
  it.each([
    ["Esc on a working agent stops it", "escape", { working: true }, "stop"],
    ["Esc on an idle one is Back", "escape", {}, null],
    ["Esc closes the skills menu first", "escape", { menu: true, working: true }, "closeMenu"],
    ["Esc in a tablet's pane empties it", "escape", { leaves: true }, "leave"],
    ["the swipe never stops an agent", "swipe", { working: true }, null],
    ["the swipe in a tablet's pane empties it", "swipe", { working: true, leaves: true }, "leave"],
    ["Alt+Right shows the terminal", "terminal", {}, "terminal"],
    ["Alt+Left shows the chat", "chat", { mode: "terminal" }, "chat"],
    ["the view already shown", "chat", {}, null],
    ["an agent with no chat to show", "chat", { mode: "terminal", readable: false }, null],
    ["Enter is the box's", "enter", { working: true, leaves: true }, null],
    ["and so is the voice key", "voice", { leaves: true }, null],
  ] as [string, Key, object, string | null][])("%s", (_name, key, more, does) => { expect(chatKey(key, { ...on, ...more })).toBe(does); });
});

describe("the box's keys", () => {
  const on = { phase: "idle", canSend: true } as const;
  it.each([
    ["Enter sends", "enter", {}, "send"],
    ["Enter with nothing to send doesn't stop the agent", "enter", { canSend: false }, "nothing"],
    ["the voice key records", "voice", {}, "record"],
    ["the voice key again ends it and sends", "voice", { phase: "recording" }, "endAndSend"],
    ["the voice key while it's being written", "voice", { phase: "transcribing" }, "nothing"],
    ["Enter while recording ends it and sends", "enter", { phase: "recording", canSend: false }, "endAndSend"],
    ["Enter while it's being written sends it once it is", "enter", { phase: "transcribing", canSend: false }, "endAndSend"],
    ["Enter while recording, with the focus elsewhere", "saidSend", { phase: "recording" }, "endAndSend"],
    ["Shift+Enter while recording ends it and keeps the text", "saidKeep", { phase: "recording" }, "endAndKeep"],
    ["Alt+Enter queues", "queue", {}, "queue"],
    ["Alt+Enter with nothing to send", "queue", { canSend: false }, "nothing"],
    ["Alt+Enter while recording", "queue", { phase: "recording" }, "nothing"],
    ["Ctrl+V with an image", "paste", { canSend: false }, "paste"],
    ["walking the agents is the screen's", "agentUp", {}, null],
    ["Esc while recording drops it", "escape", { phase: "recording" }, "cancel"],
    ["Esc otherwise is the screen's", "escape", {}, null],
    ["the swipe is the screen's", "swipe", { phase: "recording" }, null],
  ] as [string, Key, object, string | null][])("%s", (_name, key, more, does) => { expect(boxKey(key, { ...on, ...more })).toBe(does); });
});
